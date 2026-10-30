package com.edutrack.app;

/** Pure, JVM-testable helpers for safe download handling. No android imports. */
public final class SafeDl {
    public static final String APP_ORIGIN = "https://edutrack-two-mauve.vercel.app";

    private SafeDl() {}

    /** Only http(s) URLs from the app origin may be fetched for download. */
    public static boolean isAllowedHttpUrl(String url) {
        return url != null && (url.startsWith(APP_ORIGIN + "/") || url.equals(APP_ORIGIN));
    }

    /* Framework-origin gate for web-message save calls: EXACT serialized-origin match
       AND main frame. Subframes are rejected even on the app origin; anything that is
       not precisely the app origin (other host, http, port-qualified, null) is rejected. */
    public static boolean maySave(String origin, boolean isMainFrame) {
        return isMainFrame && APP_ORIGIN.equals(origin);
    }

    /** Pick a download filename: content-disposition wins, then URL path, else fallback. */
    public static String pickFileName(String contentDisposition, String url, String fallback) {
        String n = null;
        if (contentDisposition != null) {
            for (String part : contentDisposition.split(";")) {
                part = part.trim();
                if (part.toLowerCase().startsWith("filename=")) {
                    n = part.substring(9).trim();
                    if (n.length() >= 2 && n.startsWith("\"") && n.endsWith("\"")) n = n.substring(1, n.length() - 1);
                }
            }
        }
        if ((n == null || n.isEmpty()) && url != null && url.startsWith("http")) {
            String p = url.split("[?#]", 2)[0];
            int i = p.lastIndexOf('/');
            if (i >= 0 && i < p.length() - 1) n = p.substring(i + 1);
        }
        if (n == null || n.isEmpty()) n = fallback == null ? "download" : fallback;
        return sanitizeFileName(n);
    }

    /** Strip path separators, control chars and trim; never allow empty/dotty names. */
    public static String sanitizeFileName(String name) {
        if (name == null) return "download";
        StringBuilder b = new StringBuilder(name.length());
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c == '/' || c == '\\' || c < 0x20 || c == 0x7f) b.append('_');
            else b.append(c);
        }
        String s = b.toString().trim();
        while (s.startsWith(".")) s = s.substring(1);
        if (s.isEmpty()) s = "download";
        return s.length() > 120 ? s.substring(s.length() - 120) : s;
    }

}
