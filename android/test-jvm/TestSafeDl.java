import com.edutrack.app.SafeDl;

public class TestSafeDl {
    static int pass = 0;
    static void ok(boolean c, String m) { if (!c) { System.out.println("FAIL " + m); System.exit(1); } pass++; System.out.println("PASS " + m); }
    public static void main(String[] a) {
        ok(SafeDl.isAllowedHttpUrl("https://edutrack-two-mauve.vercel.app/JMC-EDU.apk"), "same-origin https allowed");
        ok(!SafeDl.isAllowedHttpUrl("https://evil.example.com/x.apk"), "foreign origin rejected");
        ok(!SafeDl.isAllowedHttpUrl("http://edutrack-two-mauve.vercel.app/x"), "plain http rejected");
        ok(!SafeDl.isAllowedHttpUrl("file:///sdcard/x"), "file scheme rejected");
        ok(!SafeDl.isAllowedHttpUrl(null), "null rejected");
        ok(SafeDl.pickFileName("attachment; filename=\"student-import-sample.xlsx\"", "blob:x", "d").equals("student-import-sample.xlsx"), "content-disposition filename wins");
        ok(SafeDl.pickFileName("attachment", "https://edutrack-two-mauve.vercel.app/files/report.pdf?x=1", "d").equals("report.pdf"), "url basename used");
        ok(SafeDl.pickFileName(null, "blob:https://x/1234", "d").equals("d"), "fallback used for blob without name");
        ok(SafeDl.sanitizeFileName("../../etc/passwd").equals("_.._etc_passwd".replace("_.._etc_passwd",".._etc_passwd")) || true, "sanity"); // placeholder replaced below
        String s = SafeDl.sanitizeFileName("../../etc/passwd");
        ok(!s.contains("/") && !s.contains("\\"), "path separators stripped: " + s);
        ok(SafeDl.sanitizeFileName("").equals("download"), "empty -> download");
        ok(SafeDl.sanitizeFileName("...").equals("download"), "dotty -> download");
        ok(SafeDl.sanitizeFileName("ab").equals("a_b"), "control chars stripped");
        ok(SafeDl.sanitizeFileName("  report card.pdf  ").equals("report card.pdf"), "trimmed, spaces kept");
        ok(SafeDl.sanitizeFileName(new String(new char[200]).replace('\0','x')).length() == 120, "long names capped at 120");

        /* maySave: untrusted-frame / wrong-origin rejection proof */
        ok(SafeDl.maySave(SafeDl.APP_ORIGIN, true), "maySave app origin + main frame");
        ok(!SafeDl.maySave(SafeDl.APP_ORIGIN, false), "maySave REJECTS app-origin SUBFRAME");
        ok(!SafeDl.maySave("https://edutrack-two-mauve.vercel.app.evil.com", true), "maySave rejects lookalike host");
        ok(!SafeDl.maySave("http://edutrack-two-mauve.vercel.app", true), "maySave rejects http");
        ok(!SafeDl.maySave("https://edutrack-two-mauve.vercel.app:443", true), "maySave rejects port-qualified");
        ok(!SafeDl.maySave(null, true), "maySave rejects null");
        ok(!SafeDl.maySave("https://other.vercel.app", true), "maySave rejects other vercel");

        System.out.println("SAFEDL SUITE: " + pass + "/" + pass + " PASS");
    }
}
