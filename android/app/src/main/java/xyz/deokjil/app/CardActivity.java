package xyz.deokjil.app;

// 덕질역 교통카드 잔액 읽기: 폰 뒤에 카드를 대면 안드로이드가 이 화면을 열어요(TECH_DISCOVERED).
//  · 한국: 티머니·캐시비·레일플러스 등 KS X 6924 카드(IsoDep) — SELECT 앱 → GET BALANCE(90 4C), 거래 기록 READ RECORD(SFI 4)
//  · 일본: Suica·PASMO·ICOCA 등 교통계 IC(FeliCa, NfcF) — 이용 이력 서비스 0x090F 를 암호 없이 읽기(최근 20건, 첫 줄에 잔액)
// 읽은 결과는 서버로 보내지 않고 주소의 # 뒤(해시)에 담아 덕질역 화면(#/card/r/…)을 열어요. 해시는 서버로 가지 않아요.
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.nfc.tech.NfcF;
import android.os.Bundle;
import android.util.Base64;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public class CardActivity extends Activity {
    private static final String[][] KR_APPS = {
            {"D4100000030001", "티머니"},
            {"D4100000140001", "캐시비"},
            {"D4100000300001", "레일플러스·한페이"},
            {"D4106509900020", "K-Cash"},
    };

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handle(i);
    }

    private void handle(Intent intent) {
        final Tag tag = intent == null ? null : (Tag) intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
        if (tag == null) { open(err("카드를 못 찾았어요. 폰 뒷면 가운데에 카드를 대 주세요.")); return; }
        Toast.makeText(this, "💳 카드 읽는 중… 떼지 마세요", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            JSONObject r;
            try {
                r = read(tag);
            } catch (Exception e) {
                r = err("카드를 읽다가 끊겼어요. 카드를 떼지 말고 2초쯤 대고 있어 주세요.");
            }
            final JSONObject out = r;
            runOnUiThread(() -> open(out));
        }).start();
    }

    private JSONObject read(Tag tag) throws Exception {
        String[] techs = tag.getTechList();
        for (String t : techs) if (t.equals(NfcF.class.getName())) return readFelica(NfcF.get(tag));
        for (String t : techs) if (t.equals(IsoDep.class.getName())) return readKr(IsoDep.get(tag));
        return err("교통카드가 아닌 것 같아요 (" + String.join(", ", techs).replace("android.nfc.tech.", "") + ")");
    }

    /* ---------- 한국 KS X 6924 ---------- */
    private JSONObject readKr(IsoDep iso) throws Exception {
        iso.connect();
        iso.setTimeout(3000);
        try {
            for (String[] app : KR_APPS) {
                byte[] aid = hex(app[0]);
                byte[] sel = new byte[6 + aid.length];
                sel[0] = 0x00; sel[1] = (byte) 0xA4; sel[2] = 0x04; sel[3] = 0x00; sel[4] = (byte) aid.length;
                System.arraycopy(aid, 0, sel, 5, aid.length);
                sel[sel.length - 1] = 0x00;
                byte[] fci = iso.transceive(sel);
                if (!ok(fci)) continue;
                byte[] bal = iso.transceive(new byte[]{(byte) 0x90, 0x4C, 0x00, 0x00, 0x04});
                if (!ok(bal) || bal.length < 6) continue;
                long balance = beInt(bal, 0, 4);
                JSONObject r = new JSONObject();
                r.put("k", "kr");
                r.put("name", app[1]);
                r.put("bal", balance);
                String csn = purseCsn(fci);
                if (csn != null) r.put("id", csn);
                r.put("hist", krHistory(iso));
                return r;
            }
        } finally {
            try { iso.close(); } catch (Exception ignored) {}
        }
        return err("잔액을 읽을 수 없는 카드예요. 티머니·캐시비 같은 선불 교통카드만 돼요 (후불·신용카드는 잔액이 없어요).");
    }

    // FCI 안의 B0(구매 정보)에서 카드 번호(8바이트, 4~12)
    private static String purseCsn(byte[] fci) {
        for (int i = 0; i + 2 < fci.length - 2; i++) {
            if ((fci[i] & 0xff) == 0xB0) {
                int len = fci[i + 1] & 0xff;
                if (len >= 12 && i + 2 + 12 <= fci.length) return hexStr(Arrays.copyOfRange(fci, i + 2 + 4, i + 2 + 12));
            }
        }
        return null;
    }

    private static JSONArray krHistory(IsoDep iso) {
        JSONArray a = new JSONArray();
        try {
            for (int rec = 1; rec <= 20; rec++) {
                byte[] r = iso.transceive(new byte[]{0x00, (byte) 0xB2, (byte) rec, (byte) ((4 << 3) | 4), 0x00});
                if (!ok(r) || r.length < 35) break;
                long bal = beInt(r, 2, 4), amt = beInt(r, 10, 4);
                String dt = hexStr(Arrays.copyOfRange(r, 26, 33)); // YYYYMMDDhhmmss
                if (!dt.matches("20\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])\\d{6}") || bal > 2000000 || amt > 2000000) continue;
                JSONObject o = new JSONObject();
                o.put("d", dt.substring(0, 4) + "-" + dt.substring(4, 6) + "-" + dt.substring(6, 8) + " " + dt.substring(8, 10) + ":" + dt.substring(10, 12));
                o.put("bal", bal);
                o.put("amt", amt);
                o.put("ty", r[0] & 0xff);
                a.put(o);
            }
        } catch (Exception ignored) { /* 기록은 못 읽어도 잔액만 */ }
        return a;
    }

    /* ---------- 일본 FeliCa (교통계 IC) ---------- */
    private JSONObject readFelica(NfcF f) throws Exception {
        f.connect();
        f.setTimeout(1500);
        try {
            byte[] idm = f.getTag().getId();
            // 교통계 공통 영역(시스템 코드 0x0003)을 콕 집어 부름 — はやかけん·nimoca 등 여러 시스템이 든 카드는
            // 기본 IDm이 교통 영역이 아닐 수 있어서, 0x0003 시스템의 IDm으로 이력을 읽어요.
            try {
                byte[] poll = f.transceive(new byte[] { 6, 0x00, 0x00, 0x03, 0x01, 0x0F });
                if (poll != null && poll.length >= 10 && poll[1] == 0x01) idm = Arrays.copyOfRange(poll, 2, 10);
            } catch (Exception ignored) { /* 못 부르면 기본 IDm 그대로 */ }
            JSONArray hist = new JSONArray();
            long balance = -1;
            byte[] prev = null;
            JSONObject prevObj = null;
            outer:
            for (int start = 0; start < 20; start += 4) {
                int n = Math.min(4, 20 - start);
                ByteArrayOutputStream cmd = new ByteArrayOutputStream();
                cmd.write(0); // 길이 자리
                cmd.write(0x06); // Read Without Encryption
                cmd.write(idm, 0, idm.length);
                cmd.write(1); // 서비스 1개
                cmd.write(0x0F); cmd.write(0x09); // 0x090F 이용 이력 (리틀 엔디언)
                cmd.write(n);
                for (int i = 0; i < n; i++) { cmd.write(0x80); cmd.write(start + i); }
                byte[] c = cmd.toByteArray();
                c[0] = (byte) c.length;
                byte[] res = f.transceive(c);
                if (res == null || res.length < 13 || res[10] != 0) break; // 상태 플래그 1 이 0 이 아니면 끝
                int cnt = res[12] & 0xff;
                for (int i = 0; i < cnt; i++) {
                    int o = 13 + i * 16;
                    if (o + 16 > res.length) break outer;
                    byte[] blk = Arrays.copyOfRange(res, o, o + 16);
                    boolean empty = true;
                    for (byte x : blk) if (x != 0) { empty = false; break; }
                    if (empty) break outer;
                    long bal = (blk[10] & 0xff) | ((blk[11] & 0xff) << 8);
                    if (balance < 0) balance = bal;
                    int d = ((blk[4] & 0xff) << 8) | (blk[5] & 0xff);
                    int y = 2000 + (d >> 9), m = (d >> 5) & 0xf, day = d & 0x1f;
                    JSONObject h = new JSONObject();
                    h.put("d", String.format("%04d-%02d-%02d", y, m, day));
                    h.put("bal", bal);
                    h.put("term", blk[0] & 0xff);
                    h.put("proc", blk[1] & 0x7f);
                    h.put("in", hexStr(Arrays.copyOfRange(blk, 6, 8)));
                    h.put("out", hexStr(Arrays.copyOfRange(blk, 8, 10)));
                    h.put("rg", blk[15] & 0xff); // 지역 코드(위 2비트 탄 역·다음 2비트 내린 역)
                    if (prevObj != null && prev != null) prevObj.put("amt", ((prev[10] & 0xff) | ((prev[11] & 0xff) << 8)) - bal);
                    hist.put(h);
                    prev = blk;
                    prevObj = h;
                }
                if (cnt < n) break;
            }
            if (balance < 0) return err("일본 교통 IC 이력을 못 읽었어요. Suica·PASMO·ICOCA·はやかけん 같은 교통계 카드만 돼요 (모바일 Suica는 안 될 수 있어요).");
            JSONObject r = new JSONObject();
            r.put("k", "jp");
            r.put("name", "일본 교통 IC");
            r.put("bal", balance);
            r.put("id", hexStr(idm));
            r.put("hist", hist);
            return r;
        } finally {
            try { f.close(); } catch (Exception ignored) {}
        }
    }

    /* ---------- 화면 열기 ---------- */
    private void open(JSONObject r) {
        try { r.put("at", System.currentTimeMillis()); } catch (Exception ignored) {}
        String b64 = Base64.encodeToString(r.toString().getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        Uri u = Uri.parse("https://deokjil.xyz/main.html?app=android&v=" + BuildConfig.VERSION_CODE + "#/card/r/" + b64);
        Intent i = new Intent(Intent.ACTION_VIEW, u);
        i.setClassName(this, "com.google.androidbrowserhelper.trusted.LauncherActivity");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { startActivity(i); } catch (Exception e) { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
        finish();
    }

    private static JSONObject err(String msg) {
        JSONObject r = new JSONObject();
        try { r.put("err", msg); } catch (Exception ignored) {}
        return r;
    }

    private static boolean ok(byte[] r) {
        return r != null && r.length >= 2 && (r[r.length - 2] & 0xff) == 0x90 && r[r.length - 1] == 0x00;
    }

    private static long beInt(byte[] b, int off, int len) {
        long v = 0;
        for (int i = 0; i < len; i++) v = (v << 8) | (b[off + i] & 0xff);
        return v;
    }

    private static byte[] hex(String s) {
        byte[] o = new byte[s.length() / 2];
        for (int i = 0; i < o.length; i++) o[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        return o;
    }

    private static String hexStr(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02X", x));
        return sb.toString();
    }
}
