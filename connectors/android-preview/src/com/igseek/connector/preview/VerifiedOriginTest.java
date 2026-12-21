package com.igseek.connector.preview;

public final class VerifiedOriginTest {
    public static void main(String[] args) {
        pass(" HTTPS://IGSEEKAI.VERCEL.APP:443/ ", "https://igseekai.vercel.app/app?tab=assistant");
        pass("https://igseekai-test-preview-ansofttop-8548s-projects.vercel.app",
            "https://igseekai-test-preview-ansofttop-8548s-projects.vercel.app/app?tab=assistant");
        for (String value : new String[] {
            null, "", "http://igseekai.vercel.app", "https://igseekai.vercel.app:444",
            "https://igseekai.vercel.app/app", "https://igseekai.vercel.app/?token=credential",
            "https://igseekai.vercel.app/#fragment", "https://user@igseekai.vercel.app",
            "https://igseekai.vercel.app@elsewhere.invalid", "https://igseekai.vercel.app.other.invalid",
            "https://igseekai-copy-vercel.vercel.app", "https://igseekai-ansofttop-8548s-projects.vercel.app.bad.invalid",
            "file:///system", "javascript:alert(1)", "https://igseekai.vercel.app\\chat" }) {
            if (VerifiedOrigin.receiver(value) != null) throw new AssertionError("Unexpected approval: " + value);
        }
        System.out.println("Android receiver address tests passed");
    }
    private static void pass(String value, String expected) {
        if (!expected.equals(VerifiedOrigin.receiver(value))) throw new AssertionError("Wrong result for " + value);
    }
}
