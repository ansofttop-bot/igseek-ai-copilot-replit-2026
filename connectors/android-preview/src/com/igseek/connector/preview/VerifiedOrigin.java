package com.igseek.connector.preview;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.regex.Pattern;

final class VerifiedOrigin {
    static final String PRODUCTION_HOST = "igseekai.vercel.app";
    static final String RECEIVER_ROUTE = "/app?tab=assistant";
    private static final Pattern TEAM_PREVIEW = Pattern.compile("^igseekai(?:-[a-z0-9]+)+-ansofttop-8548s-projects\\.vercel\\.app$");

    private VerifiedOrigin() {}

    static String normalize(String value) {
        if (value == null || value.length() > 260) return null;
        final URI uri;
        try {
            uri = new URI(value.trim());
        } catch (URISyntaxException e) {
            return null;
        }
        final String rawHost = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || rawHost == null ||
                uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
                (uri.getPort() != -1 && uri.getPort() != 443) ||
                !(uri.getRawPath() == null || uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath()))) return null;
        final String host = rawHost.toLowerCase(Locale.ROOT);
        if (!PRODUCTION_HOST.equals(host) && !TEAM_PREVIEW.matcher(host).matches()) return null;
        return "https://" + host;
    }

    static String receiver(String value) {
        final String origin = normalize(value);
        return origin == null ? null : origin + RECEIVER_ROUTE;
    }
}
