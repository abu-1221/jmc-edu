package com.jmc.edu.test;

import androidx.test.espresso.Espresso;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.LargeTest;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject;
import androidx.test.uiautomator.UiSelector;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * Per-role login + READ-ONLY strengthened workflow checks for the EduTrack wrapper.
 * Credentials arrive ONLY as instrumentation args (-e USER_<ROLE> / -e PASS_<ROLE>).
 * Per page: hash-stay + real readiness (no 'Loading...' + page-specific marker from
 * the owning source) + error signatures absent (.err card, TypeError text, Retry).
 * Per role extras: unknown-route fallback, real hardware back (onBackPressed ->
 * webView.goBack), logout (token cleared + login form). dialogs are exercised through the REAL native UI
 * because the stock WebChromeClient auto-cancels JS confirm dialogs on-device.
 * No production writes: no attendance/marks/approval/user mutations.
 */
@RunWith(AndroidJUnit4.class)
@LargeTest
public class WebFlowTest {

    private static final long TIMEOUT_MS = 30000;

    private String eval(WebView wv, String js) throws Exception {
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<String> out = new AtomicReference<>("");
        wv.post(() -> wv.evaluateJavascript(js, v -> { out.set(v == null ? "" : v); latch.countDown(); }));
        latch.await(10, TimeUnit.SECONDS);
        return out.get();
    }

    private WebView findWebView(Activity a) {
        android.view.ViewGroup root = (android.view.ViewGroup) a.findViewById(android.R.id.content);
        return findWv(root);
    }
    private WebView findWv(android.view.ViewGroup g) {
        for (int i = 0; i < g.getChildCount(); i++) {
            android.view.View v = g.getChildAt(i);
            if (v instanceof WebView) return (WebView) v;
            if (v instanceof android.view.ViewGroup) {
                WebView w = findWv((android.view.ViewGroup) v);
                if (w != null) return w;
            }
        }
        return null;
    }

    private void waitFor(WebView wv, String jsBool, String what) throws Exception {
        long end = System.currentTimeMillis() + TIMEOUT_MS;
        while (System.currentTimeMillis() < end) {
            String r = eval(wv, jsBool);
            if (r.contains("true")) return;
            Thread.sleep(400);
        }
        assertTrue("timeout waiting for: " + what, false);
    }

    private WebView launchFresh() throws Exception {
        final android.app.Instrumentation inst = InstrumentationRegistry.getInstrumentation();
        android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_MAIN)
                .setClassName("com.jmc.edu", "com.edutrack.app.MainActivity")
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK | android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK);
        final android.app.Activity act = inst.startActivitySync(i);
        final WebView[] holder = new WebView[1];
        long wend = System.currentTimeMillis() + 15000;
        while (System.currentTimeMillis() < wend) {
            inst.runOnMainSync(() -> holder[0] = findWebView(act));
            if (holder[0] != null) break;
            Thread.sleep(300);
        }
        WebView wv = holder[0];
        assertNotNull("WebView not found", wv);
        eval(wv, "localStorage.clear(); location.reload(); 'reset'");
        Thread.sleep(1500);
        waitFor(wv, "!!document.getElementById('lm')", "login form");
        return wv;
    }

    private WebView loginAs(String role, String expectedHashPrefix) throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        String user = args.getString("USER_" + role);
        String pass = args.getString("PASS_" + role);
        assertNotNull("missing instrumentation arg USER_" + role, user);
        assertNotNull("missing instrumentation arg PASS_" + role, pass);
        WebView wv = launchFresh();
        eval(wv, "var m=document.getElementById('lm'); m.value='" + user + "';"
                + "var p=document.getElementById('lp'); p.value='" + pass + "';"
                + "document.getElementById('lbtn').click(); 'clicked'");
        waitFor(wv, "!!localStorage.getItem('et_token')", "login token for " + role);
        waitFor(wv, "location.hash.indexOf('" + expectedHashPrefix + "')===0", "home hash " + expectedHashPrefix);
        waitFor(wv, "document.getElementById('app') && !document.getElementById('app').innerText.includes('Loading...') && document.getElementById('app').innerText.length>50",
                "dashboard render for " + role);
        assertClean(wv, role + " dashboard");
        return wv;
    }

    private void assertClean(WebView wv, String where) throws Exception {
        String t = eval(wv, "var a=document.getElementById('app'); a?a.innerText:''");
        for (String bad : new String[]{"Cannot set properties", "Cannot read properties", "Something went wrong", "Retry"})
            assertTrue("error signature '" + bad + "' visible on " + where, !t.contains(bad));
        String errs = eval(wv, "String(document.querySelectorAll('#app .err').length)");
        assertTrue("visible .err card on " + where + " (count=" + errs + ")", errs.contains("0"));
    }

    private void visitModule(WebView wv, String hash, String marker) throws Exception {
        eval(wv, "location.hash='" + hash + "'; 'nav'");
        waitFor(wv, "location.hash==='" + hash + "'", "stay on " + hash);
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('" + marker + "')",
                "ready marker '" + marker + "' on " + hash);
        assertClean(wv, hash);
    }

    private void testUnknownRoute(WebView wv, String home, String homeMarker) throws Exception {
        eval(wv, "location.hash='#/definitely-not-a-page'; 'nav'");
        waitFor(wv, "location.hash==='" + home + "'", "fallback to " + home);
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('" + homeMarker + "')",
                "home marker after fallback");
        assertClean(wv, "unknown-route fallback");
    }

    private void testBack(WebView wv, String home, String homeMarker) throws Exception {
        /* Known sequence: we are at `home` (unknown-route fallback just landed there).
           Navigate home -> #/profile, read the WebView's REAL history state, then press
           ONE hardware back and assert the actual destination. If canGoBack() is false,
           hash routes created no WebView history on this build and Back exits the shell:
           that is the delivered shell behavior, not a regression, so we record and skip
           instead of pressing and killing the app mid-suite. */
        eval(wv, "location.hash='#/profile'; 'nav'");
        waitFor(wv, "location.hash==='#/profile'", "on #/profile for back test");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Logout')",
                "profile ready for back test");
        final boolean[] cgb = new boolean[1];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> cgb[0] = wv.canGoBack());
        /* Hardware Back from #/profile MUST return to the previous in-app route.
           Hash routes create no WebView history, so the shell must walk its own
           route stack; a failure here is the real back-nav defect, never skipped. */
        android.util.Log.i("WebFlowTest", "back test: canGoBack=" + cgb[0]);
        Espresso.pressBack();
        waitFor(wv, "location.hash==='" + home + "'", "hardware back returns to " + home);
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('" + homeMarker + "')",
                "home marker after back");
    }

    private void testLogout(WebView wv) throws Exception {
        /* REAL user flow: tapping Logout opens the shell's NATIVE confirm dialog
           (onJsConfirm); pressing its OK completes logout. No JS override. */
        UiDevice dev = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        eval(wv, "location.hash='#/profile'; 'nav'");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Logout')",
                "profile ready for logout");
        eval(wv, "document.querySelector('[data-logout]').click(); 'clicked'");
        UiObject okb = dev.findObject(new UiSelector().textMatches("(?i)ok"));
        assertTrue("native OK on logout confirm dialog", okb.waitForExists(6000));
        okb.click();
        waitFor(wv, "!localStorage.getItem('et_token') && location.hash==='#/login' && !!document.getElementById('lm')",
                "logout: token cleared + login form shown");
    }

    private void workflow(String role, String home, String homeMarker, String[][] pages) throws Exception {
        WebView wv = loginAs(role, home);
        for (String[] p : pages) visitModule(wv, p[0], p[1]);
        testUnknownRoute(wv, home, homeMarker);
        testBack(wv, home, homeMarker);
        testLogout(wv);
    }

    @Test public void role_student() throws Exception {
        workflow("STUDENT", "#/home", "Overall attendance", new String[][]{
            {"#/att","Mark present"},{"#/result","Results"},{"#/fees","Exam Fees"},{"#/timetable","Time Table"},
            {"#/materials","Study Materials"},{"#/quizzes","Quizzes"},{"#/assignments","Assignments"},
            {"#/calendar","College Calendar"},{"#/library","Library"},{"#/profile","Logout"}});
    }
    @Test public void role_parent() throws Exception {
        workflow("PARENT", "#/p/home", "Parent View", new String[][]{{"#/profile","Logout"}});
    }
    @Test public void role_staff() throws Exception {
        workflow("STAFF", "#/s/home", "Staff Home", new String[][]{
            {"#/s/mark","Mark Attendance"},{"#/s/marks","Marks Sheet"},{"#/s/manage","Add student"},
            {"#/s/college","College Records"},{"#/s/library","Library Desk"},{"#/s/semester","Semester Results"},
            {"#/s/fees","Fee Ledger"},{"#/materials","Study Materials"},{"#/announce","Announcements"},{"#/profile","Logout"}});
    }
    @Test public void role_incharge() throws Exception {
        workflow("INCHARGE", "#/s/home", "Staff Home", new String[][]{
            {"#/s/mark","Mark Attendance"},{"#/s/marks","Marks Sheet"},{"#/s/manage","Add student"},
            {"#/s/college","College Records"},{"#/s/library","Library Desk"},{"#/s/semester","Semester Results"},
            {"#/s/fees","Fee Ledger"},{"#/s/consol","Consolidated"},{"#/materials","Study Materials"},
            {"#/announce","Announcements"},{"#/profile","Logout"}});
    }
    @Test public void role_admin() throws Exception {
        workflow("ADMIN", "#/s/home", "Staff Home", new String[][]{
            {"#/s/mark","Mark Attendance"},{"#/s/marks","Marks Sheet"},{"#/s/manage","Add student"},
            {"#/s/college","College Records"},{"#/s/library","Library Desk"},{"#/s/semester","Semester Results"},
            {"#/s/fees","Fee Ledger"},{"#/s/consol","Consolidated"},{"#/s/approvals","Edit Requests"},
            {"#/a/logic","Marking Logic"},{"#/a/students","View a Student"},{"#/x/users","User Management"},
            {"#/materials","Study Materials"},{"#/announce","Announcements"},{"#/profile","Logout"}});
    }
    @Test public void role_superadmin() throws Exception {
        workflow("SUPERADMIN", "#/s/home", "Staff Home", new String[][]{
            {"#/s/mark","Mark Attendance"},{"#/s/marks","Marks Sheet"},{"#/s/manage","Add student"},
            {"#/s/college","College Records"},{"#/s/library","Library Desk"},{"#/s/semester","Semester Results"},
            {"#/s/fees","Fee Ledger"},{"#/s/consol","Consolidated"},{"#/s/approvals","Edit Requests"},
            {"#/a/logic","Marking Logic"},{"#/a/students","View a Student"},{"#/x/users","User Management"},
            {"#/materials","Study Materials"},{"#/announce","Announcements"},{"#/profile","Logout"}});
    }

    /* v2.2 shell: JS confirm Cancel must NOT log out; OK must log out (native UI). */
    @Test public void shell_dialog_logout_cancel() throws Exception {
        WebView wv = loginAs("STAFF", "#/s/home");
        UiDevice dev = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        eval(wv, "location.hash='#/profile'; 'nav'");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Logout')",
                "profile ready");
        eval(wv, "document.querySelector('[data-logout]').click(); 'clicked'");
        UiObject cancel = dev.findObject(new UiSelector().textMatches("(?i)cancel"));
        assertTrue("native Cancel on logout confirm dialog", cancel.waitForExists(6000));
        cancel.click();
        Thread.sleep(800);
        assertTrue("session kept after native Cancel", eval(wv, "String(!!localStorage.getItem('et_token'))").contains("true"));
        waitFor(wv, "location.hash==='#/profile'", "still on profile after Cancel");
    }

    /* v2.2 shell: Manage > Download sample Excel must produce the file in Downloads. */
    @Test public void shell_download_excel() throws Exception {
        WebView wv = loginAs("ADMIN", "#/s/home");
        UiDevice dev = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
        dev.executeShellCommand("rm -f /sdcard/Download/student-import-sample.xlsx");
        eval(wv, "location.hash='#/s/manage'; 'nav'");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Add student')",
                "manage ready");
        String probe = eval(wv, "('etDl='+typeof etDl)+' inj='+(window.__etDl||0)+' btn='+(!!document.getElementById('imptpl'))");
        android.util.Log.i("WebFlowTest", "pre-click probe: " + probe);
        eval(wv, "document.getElementById('imptpl').click(); 'clicked'");
        Thread.sleep(6000);
        String probe2 = eval(wv, "('anchors='+document.querySelectorAll('a[download]').length)+' routes='+(window.__etRoutes?window.__etRoutes.length:-1)");
        android.util.Log.i("WebFlowTest", "post-click probe: " + probe2);
        String ls = dev.executeShellCommand("ls /sdcard/Download/ 2>&1");
        assertTrue("sample Excel present in Downloads, got: " + ls + " probe1=" + probe + " probe2=" + probe2, ls != null && ls.contains("student-import-sample.xlsx"));
        String size = dev.executeShellCommand("stat -c %s /sdcard/Download/student-import-sample.xlsx");
        assertTrue("xlsx non-trivial size, stat: " + size, size != null && size.trim().matches("\\d+") && Long.parseLong(size.trim()) > 1000);
        String magic = dev.executeShellCommand("head -c 2 /sdcard/Download/student-import-sample.xlsx");
        assertTrue("xlsx PK magic bytes, got: " + magic, magic != null && magic.startsWith("PK"));
    }

    /* Native race-specific evidence for the v21.4 web fix: rapid hash navigation
       while Manage/Marks renders are in flight must never paint an error card or
       clobber the destination page. */
    @Test public void shell_route_race() throws Exception {
        WebView wv = loginAs("INCHARGE", "#/s/home");
        for (int i = 0; i < 5; i++) {
            eval(wv, "location.hash='#/s/manage'; 'a'"); Thread.sleep(150);
            eval(wv, "location.hash='#/s/home'; 'b'"); Thread.sleep(150);
        }
        Thread.sleep(3500);
        waitFor(wv, "location.hash==='#/s/home'", "settled on s/home after race");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Staff Home')",
                "s/home intact after race");
        assertClean(wv, "route race manage<->home");
        for (int i = 0; i < 5; i++) {
            eval(wv, "location.hash='#/s/marks'; 'a'"); Thread.sleep(150);
            eval(wv, "location.hash='#/s/manage'; 'b'"); Thread.sleep(150);
        }
        Thread.sleep(3500);
        waitFor(wv, "location.hash==='#/s/manage'", "settled on s/manage after race");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Add student')",
                "s/manage intact after race");
        assertClean(wv, "route race marks<->manage");
    }

    /* Harness-level import check (TEST-ONLY interception): injects a fixture XLSX
       into the manage-page file input, lets the app parse and preview it, then
       intercepts the api() POST so NOTHING reaches the server. Verifies the
       client-side pipeline only - file parse, row preview, request formation.
       This is NOT production end-to-end import verification. */
    @Test public void shell_import_stubbed() throws Exception {
        WebView wv = loginAs("ADMIN", "#/s/home");
        eval(wv, "location.hash='#/s/manage'; 'nav'");
        waitFor(wv, "var a=document.getElementById('app'); a && !a.innerText.includes('Loading...') && a.innerText.includes('Add student')",
                "manage ready");
        waitFor(wv, "!!document.getElementById('impf')", "import file input present");
        eval(wv, "(async()=>{"
                + "window.__captured=null; window.__fetchCalls=0;"
                + "var _api=window.api;"
                + "window.api=function(p,o){ if(p==='admin/import-students'){ window.__captured=o.body; return Promise.resolve({inserted:o.body.rows.length,skipped:[]}); } return _api(p,o); };"
                + "var _fetch=window.fetch; window.fetch=function(){ window.__fetchCalls++; return _fetch.apply(this,arguments); };"
                + "await loadXlsx();"
                + "var ws=XLSX.utils.aoa_to_sheet([['name','reg_no','roll_no','mobile','password'],['Test One','26TST001','26T9001','9876500001',''],['Test Two','26TST002','26T9002','9876500002','']]);"
                + "var wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Students');"
                + "var out=XLSX.write(wb,{type:'array',bookType:'xlsx'});"
                + "var f=new File([out],'fixture-import.xlsx');"
                + "var dt=new DataTransfer(); dt.items.add(f);"
                + "var inp=document.getElementById('impf'); inp.files=dt.files;"
                + "inp.dispatchEvent(new Event('change'));"
                + "})(); 'injected'");
        waitFor(wv, "var p=document.getElementById('imprev'); p && p.innerText.includes('2 rows found')",
                "preview shows 2 parsed rows");
        waitFor(wv, "var g=document.getElementById('impgo'); g && g.style.display!=='none'",
                "import button visible after preview");
        eval(wv, "document.getElementById('impgo').click(); 'clicked'");
        waitFor(wv, "!!window.__captured", "stub intercepted the import POST");
        String cap = eval(wv, "var c=window.__captured; c ? ('rows='+c.rows.length+' cls='+(!!c.class_id)+' n0='+c.rows[0].name+' r0='+c.rows[0].reg_no) : 'none'");
        assertTrue("captured body has 2 rows with class_id, got: " + cap, cap.contains("rows=2") && cap.contains("cls=true") && cap.contains("n0=Test One") && cap.contains("26TST001"));
        String msg = eval(wv, "var m=document.getElementById('impmsg'); m?m.innerText:''");
        assertTrue("success message rendered from stubbed response, got: " + msg, msg.contains("2 students added"));
        String fcalls = eval(wv, "String(window.__fetchCalls)");
        assertTrue("no real network call for import (fetch count=" + fcalls + ")", fcalls.contains("0"));
        assertClean(wv, "import stubbed flow");
    }
}
