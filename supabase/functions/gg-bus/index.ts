// 덕질역 × 수도권버스 한눈에 (https://ggbusweb.rest/) — 경기도 버스정보(GBIS) 서버
// 협력 사이트가 준 Express 서버(server/bus.ts)를 Supabase Edge Function(Deno)으로 옮겼어요.
// · GBIS 인증키는 함수 비밀값(GBIS_SERVICE_KEY 또는 서비스별 GBIS_ROUTE/LOCATION/ARRIVAL/VEHICLE_SERVICE_KEY)에만 있고 브라우저로 보내지 않아요.
// · 도착정보를 조회할 때마다 그 시점의 도착 예정 정보를 bus_arrival_history 표에 저장해요(v26_bus_history.sql). 실제 도착 기록이 아니에요.
// · 주소: /functions/v1/gg-bus/<원래 /api/bus 뒤 경로>  예) /gg-bus/routes?keyword=7770
const GBIS_BASE = "https://apis.data.go.kr/6410000/";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
type ObjectRecord = Record<string, unknown>;
type BusRouterOptions = {
  fetch?: typeof globalThis.fetch;
  getServiceKey?: () => string | undefined;
  getRouteServiceKey?: () => string | undefined;
  getLocationServiceKey?: () => string | undefined;
  getArrivalServiceKey?: () => string | undefined;
  getVehicleServiceKey?: () => string | undefined;
  timeoutMs?: number;
};

class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

const invalidResponse = () =>
  new ApiError(502, "GBIS_INVALID_RESPONSE", "경기버스정보 응답 형식을 확인할 수 없습니다.");
const upstreamError = () =>
  new ApiError(502, "GBIS_UPSTREAM_ERROR", "경기버스정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
const asObject = (value: unknown): ObjectRecord | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ObjectRecord)
    : null;
const text = (value: unknown): string | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const result = String(value).trim();
  return result === "" ? null : result;
};
const number = (value: unknown): number | null => {
  if (text(value) === null) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
};
const integer = (value: unknown): number | null => {
  const result = number(value);
  return result !== null && Number.isSafeInteger(result) ? result : null;
};

// GBIS is requested as JSON, but the gateway may return XML even for JSON requests.
// Parse its small, element-only XML envelopes without fetching DTDs or external entities.
// Unexpected/malformed structures fail closed instead of becoming an empty live result.
type XmlNode = { name: string; text: string; children: XmlNode[] };
function xmlText(value: string): string {
  return value.replace(/&([^;\s<&]+);/g, (_entity, name: string) => {
    const predefined: Record<string, string> = {
      amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
    };
    if (name in predefined) return predefined[name];
    const match = /^#(?:x([0-9a-f]+)|([0-9]+))$/i.exec(name);
    if (!match) throw invalidResponse();
    const code = parseInt(match[1] ?? match[2], match[1] ? 16 : 10);
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw invalidResponse();
    return String.fromCodePoint(code);
  });
}
function parseXml(raw: string): ObjectRecord {
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw invalidResponse();
  const tokens = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let position = 0;
  for (const match of raw.matchAll(tokens)) {
    if (match.index !== position) throw invalidResponse();
    position += match[0].length;
    const token = match[0];
    if (token.startsWith("<!--") || token.startsWith("<?")) continue;
    if (token.startsWith("<![CDATA[")) {
      if (!stack.length) throw invalidResponse();
      stack[stack.length - 1].text += token.slice(9, -3);
    } else if (token.startsWith("</")) {
      const close = /^<\/\s*([\w:.-]+)\s*>$/.exec(token);
      const current = stack.pop();
      if (!close || !current || current.name !== close[1]) throw invalidResponse();
    } else if (token.startsWith("<")) {
      const open = /^<([\w:.-]+)(?:\s+[^<>]*?)?\s*(\/?)>$/.exec(token);
      if (!open || stack.length >= 32) throw invalidResponse();
      const node: XmlNode = { name: open[1], text: "", children: [] };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else if (root) throw invalidResponse();
      else root = node;
      if (!open[2]) stack.push(node);
    } else {
      if (!stack.length) {
        if (token.trim()) throw invalidResponse();
      } else {
        if (/&(?!#(?:x[0-9a-f]+|[0-9]+);|amp;|lt;|gt;|quot;|apos;)/i.test(token)) throw invalidResponse();
        stack[stack.length - 1].text += xmlText(token);
      }
    }
  }
  if (position !== raw.length || stack.length || !root) throw invalidResponse();
  function valueOf(node: XmlNode): unknown {
    if (!node.children.length) return node.text.trim();
    if (node.text.trim()) throw invalidResponse();
    const result: ObjectRecord = Object.create(null);
    for (const child of node.children) {
      const name = child.name.split(":").pop()!;
      const value = valueOf(child);
      if (Object.prototype.hasOwnProperty.call(result, name)) {
        result[name] = Array.isArray(result[name]) ? [...result[name] as unknown[], value] : [result[name], value];
      } else result[name] = value;
    }
    return result;
  }
  return { [root.name.split(":").pop()!]: valueOf(root) };
}

function parseBody(raw: string): ObjectRecord {
  try {
    const data = raw.trimStart().startsWith("<") ? parseXml(raw.trim()) : JSON.parse(raw);
    const result = asObject(data);
    if (!result) throw invalidResponse();
    return result;
  } catch {
    throw invalidResponse();
  }
}

function gatewayError(data: ObjectRecord): ApiError | null {
  const root = asObject(data.OpenAPI_ServiceResponse) ?? asObject(data.response);
  const header = asObject(root?.cmmMsgHeader) ?? asObject(root?.comMsgHeader);
  if (!root || !header) return null;
  const reason = text(header.returnReasonCode);
  // A normal GBIS response may contain an empty comMsgHeader.
  if (!reason && !text(header.errMsg)) return null;
  if (reason === "20" || reason === "30" || reason === "31") {
    return new ApiError(502, "GBIS_AUTH_ERROR", "경기버스정보 인증 또는 서비스 이용 권한을 확인해 주세요.");
  }
  if (reason === "22" || reason === "23") {
    return new ApiError(503, "GBIS_RATE_LIMIT", "경기버스정보 요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.");
  }
  return upstreamError();
}

async function readLimited(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw invalidResponse();
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw invalidResponse();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(total); let o = 0; for (const c of chunks) { all.set(c, o); o += c.byteLength; } return new TextDecoder("utf-8").decode(all);
}

function normalizeServiceKey(key: string): string {
  // data.go.kr displays both decoded and percent-encoded keys. Avoid double encoding.
  try { return /%[0-9a-f]{2}/i.test(key) ? decodeURIComponent(key) : key; }
  catch { return key; }
}

type Service = "route" | "location" | "arrival" | "vehicle";
function serviceKey(options: BusRouterOptions, service: Service): string | undefined {
  const getters = {
    route: options.getRouteServiceKey,
    location: options.getLocationServiceKey,
    arrival: options.getArrivalServiceKey,
    vehicle: options.getVehicleServiceKey,
  };
  const dedicated = getters[service]?.()?.trim()
    || Deno.env.get(`GBIS_${service.toUpperCase()}_SERVICE_KEY`)?.trim();
  return dedicated || options.getServiceKey?.()?.trim() || Deno.env.get("GBIS_SERVICE_KEY")?.trim() || undefined;
}

async function requestList(
  options: BusRouterOptions,
  path: string,
  parameter: Record<string, string>,
  listName: string,
  getServiceKey?: () => string | undefined,
  envName?: "GBIS_ROUTE_SERVICE_KEY" | "GBIS_LOCATION_SERVICE_KEY" | "GBIS_ARRIVAL_SERVICE_KEY",
): Promise<ObjectRecord[]> {
  const key = getServiceKey?.()?.trim() || (envName ? Deno.env.get(envName)?.trim() : undefined)
    || options.getServiceKey?.()?.trim() || Deno.env.get("GBIS_SERVICE_KEY")?.trim();
  if (!key) {
    throw new ApiError(503, "GBIS_KEY_MISSING", "서버에 경기버스정보 서비스 인증키가 설정되지 않았습니다.");
  }
  const url = new URL(path, GBIS_BASE);
  url.searchParams.set("serviceKey", normalizeServiceKey(key));
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(parameter)) url.searchParams.set(key, value);

  let response: Response;
  let raw: string;
  try {
    response = await (options.fetch ?? globalThis.fetch)(url, {
      headers: { Accept: "application/json, application/xml, text/xml" },
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
      redirect: "error",
    });
    raw = await readLimited(response);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new ApiError(504, "GBIS_TIMEOUT", "경기버스정보 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.");
    }
    throw upstreamError();
  }

  let data: ObjectRecord;
  try { data = parseBody(raw); }
  catch (error) { if (!response.ok) throw upstreamError(); throw error; }
  const gateway = gatewayError(data);
  if (gateway) throw gateway;
  if (!response.ok) throw upstreamError();
  const envelope = asObject(data.response);
  const header = asObject(envelope?.msgHeader);
  const resultCode = text(header?.resultCode);
  if (!envelope || !header || resultCode === null) throw invalidResponse();
  // GBIS documents 4 as "no results"; gateway errors are handled separately above.
  if (resultCode === "4" || resultCode === "04") return [];
  if (resultCode !== "0" && resultCode !== "00") throw upstreamError();
  if (!Object.prototype.hasOwnProperty.call(envelope, "msgBody")) throw invalidResponse();
  if (envelope.msgBody == null || envelope.msgBody === "") return [];
  const body = asObject(envelope.msgBody);
  if (!body) throw invalidResponse();
  const rawList = body[listName];
  if (rawList === undefined) {
    if (Object.keys(body).length) throw invalidResponse();
    return [];
  }
  if (rawList === null || rawList === "") return [];
  const list = Array.isArray(rawList) ? rawList : [rawList];
  if (!list.every((item) => asObject(item) !== null)) throw invalidResponse();
  return list as ObjectRecord[];
}

const vehicleClasses = new Map<number, string>([
  [0, "경형"], [1, "소형"], [2, "중형"], [3, "대형"], [4, "2층버스"], [8, "미확인"], [9, "폐차"],
]);
type VehicleCatalogState = {
  loadedAt: number;
  entries: Map<string, string>;
  models: Map<string, string>;
  promise: Promise<Map<string, string>> | null;
};
function normalizedPlate(value: unknown) {
  const result = text(value);
  return result ? result.replace(/\s+/g, "") : null;
}
function parseVehicleCatalog(raw: string) {
  const entries = new Map<string, string>();
  const rows = raw.replace(/^\uFEFF/, "").split("^");
  const header = rows.shift()?.replace(/\r/g, "").split("|") ?? [];
  const plateIndex = header.indexOf("plateNo");
  const typeIndex = header.indexOf("vehType");
  if (plateIndex < 0 || typeIndex < 0) throw invalidResponse();
  for (const row of rows) {
    const fields = row.replace(/\r/g, "").split("|");
    const plate = normalizedPlate(fields[plateIndex]);
    const classCode = integer(fields[typeIndex]);
    const vehicleClass = classCode === null ? undefined : vehicleClasses.get(classCode);
    if (plate && vehicleClass) entries.set(plate, vehicleClass);
  }
  return entries;
}
function parseVehicleModelCatalog(raw: string) {
  const entries = new Map<string, string>();
  const rows = raw.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const header = rows.shift()?.split(",") ?? [];
  const plateIndex = header.indexOf("차량번호");
  const manufacturerIndex = header.indexOf("제조사");
  const modelIndex = header.indexOf("차량명");
  if (plateIndex < 0 || manufacturerIndex < 0 || modelIndex < 0) throw invalidResponse();
  for (const row of rows) {
    const fields = row.split(",");
    const plate = normalizedPlate(fields[plateIndex]);
    const manufacturer = text(fields[manufacturerIndex]);
    const model = text(fields[modelIndex]);
    if (!plate || !model) continue;
    const cleanModel = model.replace(/^\[[^\]]+\]\s*/, "");
    entries.set(plate, manufacturer && cleanModel ? `${manufacturer} · ${cleanModel}` : model);
  }
  return entries;
}
// 덕질역: 원본 vehicle-models.csv 를 번호판 → "제조사 · 모델" JSON 으로 줄여서 사이트에 올려 두고, 처음 한 번 받아 와요
const MODELS_URL = Deno.env.get("GG_VEHICLE_MODELS_URL") ?? "https://deokjil.xyz/data/gg-vehicle-models.json";
function loadBundledVehicleModels() { return new Map<string, string>(); }
async function fetchVehicleModels(): Promise<Map<string, string>> {
  const entries = new Map<string, string>();
  try {
    const r = await fetch(MODELS_URL, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return entries;
    const raw = await r.json() as { m: string[]; p: Record<string, number> };
    for (const [plate, i] of Object.entries(raw.p)) if (raw.m[i]) entries.set(plate, raw.m[i]);
  } catch { /* 모델 이름 없이도 동작해요 */ }
  return entries;
}
async function loadVehicleCatalog(options: BusRouterOptions, state: VehicleCatalogState) {
  if (state.entries.size && Date.now() - state.loadedAt < 6 * 60 * 60 * 1000) return state.entries;
  if (state.promise) return state.promise;
  state.promise = (async () => {
    const key = serviceKey(options, "vehicle");
    if (!key) throw new ApiError(503, "GBIS_VEHICLE_KEY_MISSING", "서버에 차량정보 서비스 인증키가 설정되지 않았습니다.");
    const infoUrl = new URL("baseinfoservice/v2/getBaseInfoItemv2", GBIS_BASE);
    infoUrl.searchParams.set("serviceKey", normalizeServiceKey(key));
    infoUrl.searchParams.set("format", "json");
    let infoResponse: Response;
    let infoRaw: string;
    try {
      infoResponse = await (options.fetch ?? globalThis.fetch)(infoUrl, { headers: { Accept: "application/json, application/xml, text/xml" }, signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS), redirect: "error" });
      infoRaw = await readLimited(infoResponse);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw upstreamError();
    }
    const info = parseBody(infoRaw);
    const gateway = gatewayError(info);
    if (gateway) throw gateway;
    if (!infoResponse.ok) throw upstreamError();
    const envelope = asObject(info.response);
    const header = asObject(envelope?.msgHeader);
    const resultCode = text(header?.resultCode);
    const body = asObject(envelope?.msgBody);
    const item = asObject(body?.baseInfoItem);
    const downloadUrl = text(item?.vehicleDownloadUrl);
    if (!envelope || !header || resultCode === null || (resultCode !== "0" && resultCode !== "00") || !downloadUrl) throw invalidResponse();
    let parsedUrl: URL;
    try { parsedUrl = new URL(downloadUrl); } catch { throw invalidResponse(); }
    if (!/^https?:$/.test(parsedUrl.protocol) || !/^(?:openapi\.)?gbis\.go\.kr$/.test(parsedUrl.hostname)
      || parsedUrl.username || parsedUrl.password || parsedUrl.port) throw invalidResponse();
    let fileResponse: Response;
    let fileRaw: string;
    try {
      fileResponse = await (options.fetch ?? globalThis.fetch)(parsedUrl, { headers: { Accept: "text/plain, text/*, */*" }, signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS), redirect: "error" });
      fileRaw = await readLimited(fileResponse);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw upstreamError();
    }
    if (!fileResponse.ok) throw upstreamError();
    const entries = parseVehicleCatalog(fileRaw);
    state.entries = entries;
    // 차량 모델 이름(state.models)은 fetchVehicleModels() 가 따로 채워요
    state.loadedAt = Date.now();
    return entries;
  })();
  try { return await state.promise; }
  finally { state.promise = null; }
}
async function bestEffortVehicleCatalog(options: BusRouterOptions, state: VehicleCatalogState) {
  try { return await loadVehicleCatalog(options, state); }
  catch { return new Map<string, string>(); }
}
function warmVehicleCatalog(options: BusRouterOptions, state: VehicleCatalogState) {
  if (state.entries.size && Date.now() - state.loadedAt < 6 * 60 * 60 * 1000) return;
  void bestEffortVehicleCatalog(options, state);
}

const routeTypes: Record<string, string> = {
  "11": "직행좌석형시내버스", "12": "좌석형시내버스", "13": "일반형시내버스",
  "14": "광역급행형시내버스", "15": "따복형시내버스", "16": "경기순환버스",
  "21": "직행좌석형농어촌버스", "22": "좌석형농어촌버스", "23": "일반형농어촌버스",
  "30": "마을버스", "41": "고속형시외버스", "42": "좌석형시외버스", "43": "일반형시외버스",
  "51": "리무진공항버스", "52": "좌석형공항버스", "53": "일반형공항버스",
};
const unknown = "정보 없음";
function routesFrom(rows: ObjectRecord[]) {
  return rows.map((row) => {
    const id = text(row.routeId);
    const routeNumber = text(row.routeName);
    const typeCode = text(row.routeTypeCd) ?? "";
    if (!id || !routeNumber) throw invalidResponse();
    return {
      id, number: routeNumber,
      type: text(row.routeTypeName) ?? (Object.hasOwn(routeTypes, typeCode) ? routeTypes[typeCode] : unknown),
      start: text(row.startStationName) ?? unknown,
      end: text(row.endStationName) ?? unknown,
      region: text(row.regionName) ?? unknown,
      // The route-list endpoint does not document an operator field; do not confuse adminName with one.
      company: unknown,
    };
  });
}
function stationRoutesFrom(rows: ObjectRecord[]) {
  return rows.map((row) => {
    const id = text(row.routeId);
    const routeNumber = text(row.routeName);
    const typeCode = text(row.routeTypeCd) ?? "";
    if (!id || !routeNumber) throw invalidResponse();
    return {
      id,
      number: routeNumber,
      type: text(row.routeTypeName) ?? (Object.hasOwn(routeTypes, typeCode) ? routeTypes[typeCode] : unknown),
      start: unknown,
      end: text(row.routeDestName) ?? unknown,
      region: text(row.regionName) ?? unknown,
      company: unknown,
    };
  });
}
function stationSearchFrom(rows: ObjectRecord[]) {
  return rows.map((row) => {
    const id = text(row.stationId);
    const name = text(row.stationName);
    if (!id || !name) throw invalidResponse();
    const latitude = number(row.y);
    const longitude = number(row.x);
    return {
      id,
      name,
      shortId: text(row.mobileNo) ?? unknown,
      region: text(row.regionName) ?? unknown,
      lat: latitude !== null && Math.abs(latitude) <= 90 ? latitude : null,
      lng: longitude !== null && Math.abs(longitude) <= 180 ? longitude : null,
    };
  });
}
function timeValue(value: unknown) {
  const raw = text(value);
  if (!raw) return null;
  if (!/^\d{1,4}$/.test(raw) && !/^\d{1,2}:\d{2}$/.test(raw)) return null;
  const digits = raw.replace(":", "").padStart(4, "0");
  const hour = Number(digits.slice(0, 2));
  const minute = Number(digits.slice(2));
  return hour <= 47 && minute < 60 ? `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` : null;
}
function routeScheduleFrom(row: ObjectRecord) {
  const field = (prefix: string, suffix: string) => prefix ? `${prefix}${suffix}` : `${suffix[0].toLowerCase()}${suffix.slice(1)}`;
  const period = (prefix: string) => ({
    upFirst: timeValue(row[field(prefix, "UpFirstTime")]), upLast: timeValue(row[field(prefix, "UpLastTime")]),
    downFirst: timeValue(row[field(prefix, "DownFirstTime")]), downLast: timeValue(row[field(prefix, "DownLastTime")]),
  });
  return {
    weekday: period(""), saturday: period("sat"), sunday: period("sun"), holiday: period("we"),
    weekdayIntervalMin: integer(row.peekAlloc), weekdayIntervalMax: integer(row.nPeekAlloc),
  };
}
function stationsFrom(rows: ObjectRecord[]) {
  const turnSequences = new Set<number>();
  for (const row of rows) {
    const turnSeq = integer(row.turnSeq);
    if (turnSeq !== null && turnSeq > 0) turnSequences.add(turnSeq);
    const seq = integer(row.stationSeq);
    if (text(row.turnYn)?.toUpperCase() === "Y" && seq !== null && seq > 0) turnSequences.add(seq);
  }
  const turnSeq = turnSequences.size === 1 ? [...turnSequences][0] : null;
  const isYes = (value: unknown) => ['Y', 'YES', 'TRUE', '1'].includes((text(value) ?? '').toUpperCase());
  const isNo = (value: unknown) => ['N', 'NO', 'FALSE', '0'].includes((text(value) ?? '').toUpperCase());
  return rows.map((row) => {
    const id = text(row.stationId);
    const rawName = text(row.stationName);
    const order = integer(row.stationSeq);
    if (!id || !rawName || order === null || order < 0) throw invalidResponse();
    const latitude = number(row.y);
    const longitude = number(row.x);
    const nameMarker = /\s*\((?:미정차|무정차)\)\s*$/u;
    const nonStop = nameMarker.test(rawName)
      || isYes(row.passYn) || isYes(row.nonStopYn) || isYes(row.nonstopYn)
      || isNo(row.stopYn) || isNo(row.stationStopYn);
    const name = rawName.replace(nameMarker, '').trim();
    const turn = text(row.turnYn)?.toUpperCase() === "Y" || (turnSeq !== null && order === turnSeq);
    return {
      id, name, order,
      direction: turnSeq === null ? unknown : order === turnSeq ? "회차점" : order < turnSeq ? "회차 전" : "회차 후",
      lat: latitude !== null && Math.abs(latitude) <= 90 ? latitude : null,
      lng: longitude !== null && Math.abs(longitude) <= 180 ? longitude : null,
      turn,
      shortId: text(row.mobileNo) ?? unknown,
      nonStop,
    };
  }).sort((a, b) => a.order - b.order);
}
function routePointsFrom(rows: ObjectRecord[]) {
  return rows.map((row) => {
    const sequence = integer(row.lineSeq);
    const lng = number(row.x);
    const lat = number(row.y);
    if (sequence === null || sequence < 0 || lng === null || lat === null || Math.abs(lng) > 180 || Math.abs(lat) > 90) throw invalidResponse();
    return { sequence, lat, lng };
  }).sort((a, b) => a.sequence - b.sequence);
}
const vehicleTypes = new Map<number, string>([
  [0, "일반버스"], [1, "저상버스"], [2, "2층버스"],
  [5, "전세버스"], [6, "예약버스"], [7, "트롤리"],
]);
function vehiclesFrom(rows: ObjectRecord[], catalog: Map<string, string>, models: Map<string, string>) {
  return rows.map((row) => {
    const seat = integer(row.remainSeatCnt);
    const low = integer(row.lowPlate);
    const stationId = text(row.stationId);
    const seq = integer(row.stationSeq);
    const stationOrder = seq !== null && seq >= 0 ? seq : null;
    if (!stationId && stationOrder === null) throw invalidResponse();
    return {
      plate: text(row.plateNo) ?? unknown,
      stationId: stationId ?? "",
      stationOrder,
      remainingSeat: seat !== null && seat >= 0 ? seat : null,
      // Code 1 is explicitly low-floor and 0 is general. Other special vehicle codes do not establish floor height.
      lowFloor: low === 1 ? true : low === 0 ? false : null,
      vehicleType: low === null ? null : vehicleTypes.get(low) ?? null,
      model: models.get(normalizedPlate(row.plateNo) ?? "") ?? catalog.get(normalizedPlate(row.plateNo) ?? "") ?? null,
    };
  });
}
const arrivalStatus: Record<string, string> = { RUN: "운행 중", PASS: "운행 중", STOP: "운행 종료", WAIT: "회차지 대기" };
function arrivalVehicle(row: ObjectRecord, index: 1 | 2, catalog: Map<string, string>, models: Map<string, string>) {
  const suffix = String(index);
  const minutes = integer(row[`predictTime${suffix}`]);
  const seconds = integer(row[`predictTimeSec${suffix}`]);
  const plate = text(row[`plateNo${suffix}`]);
  const stationName = text(row[`stationNm${suffix}`]);
  const location = integer(row[`locationNo${suffix}`]);
  const low = integer(row[`lowPlate${suffix}`]);
  const seat = integer(row[`remainSeatCnt${suffix}`]);
  const crowded = integer(row[`crowded${suffix}`]);
  const tagless = integer(row[`taglessCd${suffix}`]);
  if (minutes === null && seconds === null && !plate && !stationName && location === null) return null;
  return {
    plate: plate ?? unknown,
    predictMinutes: minutes,
    predictSeconds: seconds,
    locationBefore: location,
    stationName: stationName ?? unknown,
    vehicleType: low === null ? null : vehicleTypes.get(low) ?? null,
    remainingSeat: seat !== null && seat >= 0 ? seat : null,
    crowded: crowded !== null && crowded >= 1 && crowded <= 4 ? crowded : null,
    tagless: tagless === 1 ? true : tagless === 0 ? false : null,
    model: models.get(normalizedPlate(plate) ?? "") ?? catalog.get(normalizedPlate(plate) ?? "") ?? null,
  };
}
function arrivalsFrom(rows: ObjectRecord[], catalog: Map<string, string>, models: Map<string, string>) {
  const row = rows[0];
  if (!row) return null;
  const stationId = text(row.stationId);
  const routeId = text(row.routeId);
  const stationOrder = integer(row.staOrder);
  if (!stationId || !routeId || stationOrder === null) throw invalidResponse();
  return {
    stationId,
    routeId,
    stationOrder,
    routeNumber: text(row.routeName) ?? unknown,
    destination: text(row.routeDestName) ?? unknown,
    status: Object.hasOwn(arrivalStatus, text(row.flag) ?? "") ? arrivalStatus[text(row.flag)!] : unknown,
    first: arrivalVehicle(row, 1, catalog, models),
    second: arrivalVehicle(row, 2, catalog, models),
  };
}


/* ---------- 도착 예정 기록 (Supabase 표) ---------- */
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const dbHeaders = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
let lastPrune = 0;
async function recordArrival(a: ObjectRecord & { observedAt: string }) {
  if (!SB_URL || !SB_KEY) return;
  await fetch(`${SB_URL}/rest/v1/bus_arrival_history`, {
    method: "POST", headers: { ...dbHeaders(), Prefer: "return=minimal" },
    body: JSON.stringify({ route_id: a.routeId, station_id: a.stationId, station_order: a.stationOrder, route_number: a.routeNumber,
      destination: a.destination, status: a.status, first: a.first ?? null, second: a.second ?? null, observed_at: a.observedAt }),
  });
  if (Date.now() - lastPrune > 6 * 3600_000) {   // 30일 지난 기록은 가끔 지워요
    lastPrune = Date.now();
    await fetch(`${SB_URL}/rest/v1/bus_arrival_history?observed_at=lt.${new Date(Date.now() - 31 * 864e5).toISOString()}`, { method: "DELETE", headers: dbHeaders() });
  }
}
async function listArrivalHistory(routeId: string, stationId: string, order: number, from: Date, to: Date) {
  if (!SB_URL || !SB_KEY) throw new Error("no db");
  const q = new URLSearchParams({ select: "*", route_id: `eq.${routeId}`, station_id: `eq.${stationId}`, station_order: `eq.${order}`, order: "observed_at.desc", limit: "240" });
  q.append("observed_at", `gte.${from.toISOString()}`); q.append("observed_at", `lte.${to.toISOString()}`);
  const r = await fetch(`${SB_URL}/rest/v1/bus_arrival_history?${q}`, { headers: dbHeaders() });
  if (!r.ok) throw new Error("db " + r.status);
  const rows = await r.json() as ObjectRecord[];
  return rows.map((x) => ({ routeId: x.route_id, stationId: x.station_id, stationOrder: x.station_order, routeNumber: x.route_number,
    destination: x.destination, status: x.status, first: x.first ?? null, second: x.second ?? null, observedAt: new Date(String(x.observed_at)).toISOString() }));
}

/* ---------- 요청 받기 ---------- */
const ALLOWED = [/^https:\/\/(www\.)?deokjil\.xyz$/, /^https:\/\/[a-z0-9-]+\.deokjil\.xyz$/, /^https:\/\/seoulgyoduck\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const cors = (origin: string | null) => {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return { "Access-Control-Allow-Origin": ok ? origin! : "https://deokjil.xyz", "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type" };
};
/* 한 접속에서 너무 많이 부르면 잠깐 막아요 (GBIS 하루 요청 한도 보호) */
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 90;
}
const options: BusRouterOptions = {};
const vehicleCatalogState: VehicleCatalogState = { loadedAt: 0, entries: new Map(), models: loadBundledVehicleModels(), promise: null };
fetchVehicleModels().then((m) => { if (m.size) vehicleCatalogState.models = m; });
const ID = /^\d{1,18}$/;

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  const fail = (error: unknown) => { const safe = error instanceof ApiError ? error : upstreamError(); return json(safe.status, { ok: false, code: safe.code, message: safe.message }); };
  if (req.method !== "GET") return json(405, { ok: false, code: "METHOD", message: "GET 요청만 받아요." });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/gg-bus/, "").replace(/\/+$/, "") || "/";
  const seg = path.split("/").filter(Boolean);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "anon";
  try {
    if (path === "/status") return json(200, { ok: true, routeConfigured: !!serviceKey(options, "route"), locationConfigured: !!serviceKey(options, "location"), arrivalConfigured: !!serviceKey(options, "arrival"), vehicleConfigured: !!serviceKey(options, "vehicle") });
    if (limited(ip)) throw new ApiError(429, "TOO_MANY", "요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.");
    const now = () => new Date().toISOString();
    const keyword = (url.searchParams.get("keyword") ?? "").trim();
    if (path === "/routes") {
      if (!keyword || keyword.length > 100) throw new ApiError(400, "INVALID_KEYWORD", "검색할 버스 번호 또는 노선명을 입력해 주세요.");
      const rows = await requestList(options, "busrouteservice/v2/getBusRouteListv2", { keyword }, "busRouteList", undefined, "GBIS_ROUTE_SERVICE_KEY");
      return json(200, { ok: true, routes: routesFrom(rows), updatedAt: now() });
    }
    if (path === "/stations") {
      if (!keyword || keyword.length > 100) throw new ApiError(400, "INVALID_KEYWORD", "검색할 정류장 이름 또는 번호를 입력해 주세요.");
      const rows = await requestList(options, "busstationservice/v2/getBusStationListv2", { keyword }, "busStationList", undefined, "GBIS_ROUTE_SERVICE_KEY");
      return json(200, { ok: true, stations: stationSearchFrom(rows), updatedAt: now() });
    }
    if (seg[0] === "stations" && seg[2] === "routes" && seg.length === 3) {
      if (!ID.test(seg[1])) throw new ApiError(400, "INVALID_STATION_ID", "올바른 정류소 ID를 입력해 주세요.");
      const rows = await requestList(options, "busstationservice/v2/getBusStationViaRouteListv2", { stationId: seg[1] }, "busRouteList", undefined, "GBIS_ROUTE_SERVICE_KEY");
      return json(200, { ok: true, routes: stationRoutesFrom(rows), updatedAt: now() });
    }
    if (seg[0] === "routes" && seg.length >= 3) {
      const id = seg[1];
      if (!ID.test(id)) throw new ApiError(400, "INVALID_ROUTE_ID", "올바른 노선 ID를 입력해 주세요.");
      if (seg.length === 3 && seg[2] === "stations") {
        const rows = await requestList(options, "busrouteservice/v2/getBusRouteStationListv2", { routeId: id }, "busRouteStationList", undefined, "GBIS_ROUTE_SERVICE_KEY");
        return json(200, { ok: true, stations: stationsFrom(rows), updatedAt: now() });
      }
      if (seg.length === 3 && seg[2] === "info") {
        const rows = await requestList(options, "busrouteservice/v2/getBusRouteInfoItemv2", { routeId: id }, "busRouteInfoItem", undefined, "GBIS_ROUTE_SERVICE_KEY");
        if (!rows[0]) throw new ApiError(404, "ROUTE_INFO_NOT_FOUND", "노선 운행정보를 찾을 수 없습니다.");
        return json(200, { ok: true, schedule: routeScheduleFrom(rows[0]), updatedAt: now() });
      }
      if (seg.length === 3 && seg[2] === "line") {
        const rows = await requestList(options, "busrouteservice/v2/getBusRouteLineListv2", { routeId: id }, "busRouteLineList", undefined, "GBIS_ROUTE_SERVICE_KEY");
        return json(200, { ok: true, points: routePointsFrom(rows), updatedAt: now() });
      }
      if (seg.length === 3 && seg[2] === "vehicles") {
        const rows = await requestList(options, "buslocationservice/v2/getBusLocationListv2", { routeId: id }, "busLocationList", undefined, "GBIS_LOCATION_SERVICE_KEY");
        if (rows.length) warmVehicleCatalog(options, vehicleCatalogState);
        const catalog = vehicleCatalogState.entries;
        return json(200, { ok: true, vehicles: vehiclesFrom(rows, catalog, vehicleCatalogState.models), catalogReady: catalog.size > 0, updatedAt: now() });
      }
      if (seg[2] === "stations" && seg[4] === "arrivals") {
        const stationId = seg[3], order = (url.searchParams.get("order") ?? "").trim();
        if (seg.length === 5) {
          if (!ID.test(stationId) || !/^\d{1,6}$/.test(order)) throw new ApiError(400, "INVALID_ARRIVAL_QUERY", "노선, 정류소, 정류소 순번을 확인해 주세요.");
          const rows = await requestList(options, "busarrivalservice/v2/getBusArrivalItemv2", { stationId, routeId: id, staOrder: order }, "busArrivalItem", undefined, "GBIS_ARRIVAL_SERVICE_KEY");
          const catalog = rows.length ? await bestEffortVehicleCatalog(options, vehicleCatalogState) : new Map<string, string>();
          const updatedAt = now();
          const arrival = arrivalsFrom(rows, catalog, vehicleCatalogState.models);
          if (arrival && (arrival.routeId !== id || arrival.stationId !== stationId || arrival.stationOrder !== Number(order))) throw invalidResponse();
          if (arrival) recordArrival({ ...arrival, observedAt: updatedAt }).catch(() => console.warn("[Bus] Arrival history capture failed."));
          return json(200, { ok: true, arrival, updatedAt });
        }
        if (seg.length === 6 && seg[5] === "history") {
          const days = Number(url.searchParams.get("days") ?? "7");
          if (!ID.test(stationId) || !/^\d{1,6}$/.test(order) || !Number.isInteger(days) || days < 1 || days > 30) throw new ApiError(400, "INVALID_HISTORY_QUERY", "노선, 정류소, 정류소 순번과 조회 기간을 확인해 주세요.");
          const to = new Date(), from = new Date(to.getTime() - days * 864e5);
          let history;
          try { history = await listArrivalHistory(id, stationId, Number(order), from, to); }
          catch { throw new ApiError(503, "ARRIVAL_HISTORY_UNAVAILABLE", "도착 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요."); }
          return json(200, { ok: true, history, from: from.toISOString(), to: to.toISOString(), capturedOnly: true });
        }
      }
    }
    return json(404, { ok: false, code: "NOT_FOUND", message: "없는 주소예요." });
  } catch (error) { return fail(error); }
});
