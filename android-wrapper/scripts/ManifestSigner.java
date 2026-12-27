import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.cert.Certificate;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;

public class ManifestSigner {
    private static final byte[] PREFIX = "IGseek Android update manifest v1\n".getBytes(StandardCharsets.UTF_8);
    private static String required(String key) {
        String value = System.getenv(key);
        if (value == null || value.isEmpty()) throw new IllegalStateException("Missing signing configuration");
        return value;
    }
    private static void run(String[] args) throws Exception {
        if (args.length != 3) throw new IllegalArgumentException();
        Path payloadFile = Path.of(args[1]);
        if (!Files.isRegularFile(payloadFile) || Files.size(payloadFile)>16384 || Files.size(payloadFile)==0) throw new IllegalArgumentException();
        byte[] payload=Files.readAllBytes(payloadFile);
        byte[] expected=HexFormat.of().parseHex(required("IGSEEK_ANDROID_RELEASE_SIGNER_SHA256").trim().replace(":",""));
        char[] storePass=required("IGSEEK_ANDROID_RELEASE_STORE_PASSWORD").toCharArray();
        char[] keyPass=required("IGSEEK_ANDROID_RELEASE_KEY_PASSWORD").toCharArray();
        String alias=required("IGSEEK_ANDROID_RELEASE_KEY_ALIAS");
        try {
            KeyStore store=KeyStore.getInstance(Path.of(args[0]).toFile(),storePass);
            Certificate cert=store.getCertificate(alias);
            if(cert==null || expected.length!=32 || !MessageDigest.isEqual(expected,MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()))) throw new SecurityException();
            if(!"RSA".equals(cert.getPublicKey().getAlgorithm()) || !(store.getKey(alias,keyPass) instanceof PrivateKey key) || !"RSA".equals(key.getAlgorithm())) throw new SecurityException();
            Signature s=Signature.getInstance("SHA256withRSA");
            s.initSign(key);s.update(PREFIX);s.update(payload);
            byte[] signature=s.sign();
            s.initVerify(cert);s.update(PREFIX);s.update(payload);
            if(!s.verify(signature)) throw new SecurityException();
            Base64.Encoder enc=Base64.getEncoder();
            String envelope="{\"payloadB64\":\""+enc.encodeToString(payload)+"\",\"signatureB64\":\""+enc.encodeToString(signature)+"\"}\n";
            Files.writeString(Path.of(args[2]),envelope,StandardCharsets.UTF_8,StandardOpenOption.CREATE_NEW);
        } finally {Arrays.fill(storePass,'\0');Arrays.fill(keyPass,'\0');}
    }
    public static void main(String[] args) {
        try {run(args);System.out.println("Manifest signature matches configured APK certificate.");}
        catch(Exception rejected) {System.err.println("Manifest signing or verification failed.");System.exit(1);}
    }
}
