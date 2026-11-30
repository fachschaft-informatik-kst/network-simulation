// Runs FILIUS's own Base64.encodeBytes on byte arrays of the given lengths
// and writes what Java returns — the reference for javaBase64 in
// packages/fls/src/exportProject.ts. The bytes of length n are
// (index * 37 + 11) mod 256, so both sides make them alike.
//
// Usage: java -cp filius.jar:lib/*:classes Base64Cases <output json> <length>...

import filius.rahmenprogramm.Base64;

import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class Base64Cases {

    public static void main(String[] args) throws Exception {
        List<Object> result = new ArrayList<>();
        for (int argument = 1; argument < args.length; argument++) {
            int length = Integer.parseInt(args[argument]);
            byte[] bytes = new byte[length];
            for (int index = 0; index < length; index++) bytes[index] = (byte) ((index * 37 + 11) % 256);
            result.add(Arrays.asList(length, Base64.encodeBytes(bytes)));
        }
        try (FileOutputStream out = new FileOutputStream(args[0])) {
            out.write((FlsOracle.Json.write(result, "") + "\n").getBytes(StandardCharsets.UTF_8));
        }
        System.out.println("base64 cases: " + result.size());
        System.exit(0);
    }
}
