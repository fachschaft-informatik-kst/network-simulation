// Reads every *.xml of a directory with java.beans.XMLDecoder and describes
// the objects it gets — the check that Java reads what
// packages/fls/src/javaBeansWriter.ts writes. Errors the decoder would only
// log are collected; strings are written escaped (see escaped). Beans are described by their read-write properties
// (java.beans.Introspector), lists, maps, arrays, Rectangle and Color by
// their content; a value met again is a reference to its first description.
//
// Usage: java -cp filius.jar:lib/*:classes BeansDump <directory> <output json>

import java.awt.Color;
import java.awt.Rectangle;
import java.beans.Introspector;
import java.beans.PropertyDescriptor;
import java.beans.XMLDecoder;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.lang.reflect.Array;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;

public class BeansDump {

    public static void main(String[] args) throws Exception {
        Map<String, Object> result = new TreeMap<>();
        List<Path> files;
        try (Stream<Path> list = Files.list(Path.of(args[0]))) {
            files = list.filter(file -> file.toString().endsWith(".xml")).sorted().toList();
        }
        for (Path file : files) {
            List<Object> errors = new ArrayList<>();
            List<Object> values = new ArrayList<>();
            try (XMLDecoder decoder = new XMLDecoder(new FileInputStream(file.toFile()), null,
                    error -> errors.add(error.getClass().getSimpleName() + ": " + error.getMessage()))) {
                BeansDump dump = new BeansDump();
                while (true) {
                    Object value;
                    try {
                        value = decoder.readObject();
                    } catch (ArrayIndexOutOfBoundsException end) {
                        break;
                    }
                    values.add(dump.describe(value, 0));
                }
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("values", values);
            entry.put("errors", errors);
            result.put(file.getFileName().toString(), entry);
        }
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write((FlsOracle.Json.write(result, "") + "\n").getBytes(StandardCharsets.UTF_8));
        }
        System.out.println("beans dump: " + files.size() + " files");
        System.exit(0);
    }

    private final IdentityHashMap<Object, Integer> seen = new IdentityHashMap<>();

    Object describe(Object value, int depth) throws Exception {
        if (value == null) return null;
        if (value instanceof Boolean flag) return flag;
        if (value instanceof String text) return tagged("string", escaped(text));
        if (value instanceof Integer number) return tagged("int", number);
        if (value instanceof Short number) return tagged("short", (int) number);
        if (value instanceof Byte number) return tagged("byte", (int) number);
        if (value instanceof Long number) return tagged("long", number.toString());
        if (value instanceof Double || value instanceof Float) return tagged(value.getClass().getSimpleName().toLowerCase(), value.toString());
        if (value instanceof Character character) return tagged("char", (int) character.charValue());
        if (value instanceof Class<?> type) return tagged("class", type.getName());
        if (value instanceof Rectangle rectangle) {
            return tagged("rectangle", List.of(rectangle.x, rectangle.y, rectangle.width, rectangle.height));
        }
        if (value instanceof Color color) {
            return tagged("color", List.of(color.getRed(), color.getGreen(), color.getBlue(), color.getAlpha()));
        }
        Integer reference = seen.get(value);
        if (reference != null) return tagged("ref", reference);
        int id = seen.size();
        seen.put(value, id);
        Map<String, Object> json = new LinkedHashMap<>();
        json.put("id", id);
        json.put("class", value.getClass().getName());
        if (value.getClass().isArray()) {
            List<Object> items = new ArrayList<>();
            for (int index = 0; index < Array.getLength(value); index++) items.add(describe(Array.get(value, index), depth + 1));
            json.put("items", items);
        } else if (value instanceof Collection<?> collection) {
            List<Object> items = new ArrayList<>();
            for (Object item : collection) items.add(describe(item, depth + 1));
            json.put("items", items);
        } else if (value instanceof Map<?, ?> map) {
            List<Object> entries = new ArrayList<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                entries.add(Arrays.asList(describe(entry.getKey(), depth + 1), describe(entry.getValue(), depth + 1)));
            }
            json.put("entries", entries);
        } else if (depth < 8) {
            Map<String, Object> properties = new TreeMap<>();
            for (PropertyDescriptor property : Introspector.getBeanInfo(value.getClass()).getPropertyDescriptors()) {
                if (property.getReadMethod() == null || property.getWriteMethod() == null) continue;
                try {
                    properties.put(property.getName(), describe(property.getReadMethod().invoke(value), depth + 1));
                } catch (Exception error) {
                    properties.put(property.getName(), tagged("error", error.getClass().getSimpleName()));
                }
            }
            json.put("properties", properties);
        }
        return json;
    }

    /**
     * Every UTF-16 unit outside printable ASCII, and the backslash, as
     * backslash-u and four hex digits, so that no encoding step can change
     * a unit (a lone surrogate would become "?" in UTF-8).
     */
    static String escaped(String text) {
        StringBuilder out = new StringBuilder();
        for (char unit : text.toCharArray()) {
            if (unit < 0x20 || unit > 0x7E || unit == '\\') out.append(String.format("\\u%04X", (int) unit));
            else out.append(unit);
        }
        return out.toString();
    }

    private static Map<String, Object> tagged(String tag, Object value) {
        Map<String, Object> json = new LinkedHashMap<>();
        json.put(tag, value);
        return json;
    }
}
