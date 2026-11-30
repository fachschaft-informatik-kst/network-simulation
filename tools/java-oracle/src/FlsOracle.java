// Reads .fls files the way Java FILIUS does and writes what it found.
// Uses FILIUS's own private loader (SzenarioVerwaltung.netzwerkLaden) by
// reflection, so the result is Java's view, not a re-implementation of it.
//
// By default it loads as FILIUS opens a file (SzenarioVerwaltung.laden): the
// archive unpacked, the project's own applications (projekt/anwendungen)
// copied where FILIUS's class loader finds them, then the configuration.
// --network loads the configuration alone (netzwerkLaden), as before M8.
//
// Usage: java -cp filius.jar:lib/*:classes FlsOracle <corpus dir> <output json> [--sha256] [--network]

import filius.gui.netzwerksicht.GUIDocuItem;
import filius.gui.netzwerksicht.GUIKabelItem;
import filius.gui.netzwerksicht.JCablePanel;
import filius.gui.netzwerksicht.GUIKnotenItem;
import filius.hardware.Kabel;
import filius.hardware.NetzwerkInterface;
import filius.hardware.Port;
import filius.hardware.knoten.Host;
import filius.hardware.knoten.InternetKnoten;
import filius.hardware.knoten.Knoten;
import filius.hardware.knoten.LokalerKnoten;
import filius.rahmenprogramm.SzenarioVerwaltung;
import filius.software.Anwendung;
import filius.software.clientserver.ClientBaustein;
import filius.software.clientserver.ServerAnwendung;
import filius.software.dateiaustausch.PeerToPeerAnwendung;
import filius.software.dhcp.DHCPServer;
import filius.software.dns.DNSServer;
import filius.software.email.AddressEntry;
import filius.software.email.Email;
import filius.software.email.EmailAnwendung;
import filius.software.email.EmailKonto;
import filius.software.email.EmailServer;
import filius.software.email.Kontakt;
import filius.software.www.WebServer;
import filius.software.firewall.Firewall;
import filius.software.firewall.FirewallRule;
import filius.software.system.Betriebssystem;
import filius.software.system.Datei;
import filius.software.system.GatewayFirmware;
import filius.software.system.InternetKnotenBetriebssystem;
import filius.software.system.ModemFirmware;
import filius.software.system.SwitchFirmware;
import filius.software.system.SystemSoftware;
import filius.software.system.VermittlungsrechnerBetriebssystem;

import java.awt.Color;
import java.awt.Font;
import java.awt.Rectangle;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public class FlsOracle {

    /** Load the configuration alone (netzwerkLaden) instead of the whole archive (laden). */
    static boolean networkOnly;
    static List<String> options;

    public static void main(String[] args) throws Exception {
        options = Arrays.asList(args).subList(2, args.length);
        networkOnly = options.contains("--network");
        Path root = Path.of(args[0]);
        List<Path> files;
        try (Stream<Path> walk = Files.walk(root)) {
            files = walk.filter(p -> p.toString().endsWith(".fls")).sorted().toList();
        }
        Map<String, Object> result = new TreeMap<>();
        for (Path file : files) {
            String name = root.relativize(file).toString();
            try {
                Map<String, Object> view = read(file);
                if (options.contains("--sha256")) view.put("sha256", sha256(Files.readAllBytes(file)));
                result.put(name, view);
            } catch (Throwable error) {
                Throwable cause = error instanceof java.lang.reflect.InvocationTargetException && error.getCause() != null
                        ? error.getCause()
                        : error;
                Map<String, Object> failure = new LinkedHashMap<>();
                failure.put("error", cause.toString());
                List<Object> frames = new ArrayList<>();
                for (StackTraceElement frame : cause.getStackTrace()) {
                    if (frames.size() == 8) break;
                    frames.add(frame.toString());
                }
                failure.put("at", frames);
                result.put(name, failure);
            }
        }
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write((Json.write(result, "") + "\n").getBytes(StandardCharsets.UTF_8));
        }
        System.out.println("corpus: " + result.size() + " files");
        // FILIUS leaves non-daemon threads behind; the JVM would never end.
        System.exit(0);
    }

    /** The position of an item in a list by identity, null when absent. */
    static Integer indexOf(List<?> list, Object item) {
        if (item == null) return null;
        for (int index = 0; index < list.size(); index++) if (list.get(index) == item) return index;
        return null;
    }

    static String sha256(byte[] bytes) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte value : java.security.MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format("%02x", value));
        return hex.toString();
    }

    /**
     * Loads the file twice. What FILIUS does not find in a file it rolls at
     * random (MAC addresses, a switch's SSID) — such values differ between
     * the two loads and are written as null, so that two runs are byte-equal.
     */
    @SuppressWarnings("unchecked")
    static Map<String, Object> read(Path file) throws Exception {
        return (Map<String, Object>) stable(load(file), load(file));
    }

    static Map<String, Object> load(Path file) throws Exception {
        if (!networkOnly) {
            List<GUIKnotenItem> nodes = new ArrayList<>();
            List<GUIKabelItem> cables = new ArrayList<>();
            List<GUIDocuItem> docs = new ArrayList<>();
            boolean success = SzenarioVerwaltung.getInstance().laden(file.toString(), nodes, cables, docs);
            return describe(success, nodes, cables, docs);
        }
        Path xml = Files.createTempFile("konfiguration", ".xml");
        try {
            extractConfiguration(file, xml);
            List<GUIKnotenItem> nodes = new ArrayList<>();
            List<GUIKabelItem> cables = new ArrayList<>();
            List<GUIDocuItem> docs = new ArrayList<>();
            Method load = SzenarioVerwaltung.class.getDeclaredMethod("netzwerkLaden", String.class, List.class,
                    List.class, List.class);
            load.setAccessible(true);
            boolean success = (Boolean) load.invoke(null, xml.toString(), nodes, cables, docs);
            return describe(success, nodes, cables, docs);
        } finally {
            Files.deleteIfExists(xml);
        }
    }

    /** The two descriptions with every value that differs between them replaced by null. */
    static Object stable(Object first, Object second) {
        if (first instanceof Map<?, ?> left && second instanceof Map<?, ?> right && left.keySet().equals(right.keySet())) {
            Map<String, Object> result = new LinkedHashMap<>();
            for (Object key : left.keySet()) result.put(key.toString(), stable(left.get(key), right.get(key)));
            return result;
        }
        if (first instanceof List<?> left && second instanceof List<?> right && left.size() == right.size()) {
            List<Object> result = new ArrayList<>();
            for (int index = 0; index < left.size(); index++) result.add(stable(left.get(index), right.get(index)));
            return result;
        }
        return java.util.Objects.equals(first, second) ? first : null;
    }

    static void extractConfiguration(Path archive, Path target) throws Exception {
        try (ZipInputStream zip = new ZipInputStream(Files.newInputStream(archive))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null;) {
                if (entry.getName().equals("projekt/konfiguration.xml")) {
                    Files.copy(zip, target, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    return;
                }
            }
        }
        throw new IllegalStateException("no projekt/konfiguration.xml");
    }

    static Map<String, Object> describe(boolean success, List<GUIKnotenItem> nodes, List<GUIKabelItem> cables,
            List<GUIDocuItem> docs) {
        Map<Port, int[]> portOwners = new IdentityHashMap<>();
        List<Object> nodeList = new ArrayList<>();
        for (int nodeIndex = 0; nodeIndex < nodes.size(); nodeIndex++) {
            GUIKnotenItem item = nodes.get(nodeIndex);
            Knoten node = item.getKnoten();
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("class", node.getClass().getSimpleName());
            json.put("name", node.getName());
            json.put("label", item.getImageLabel() == null ? null : item.getImageLabel().getTyp());
            Rectangle bounds = item.getImageLabel() == null ? null : item.getImageLabel().getBounds();
            json.put("bounds", bounds == null ? null : List.of(bounds.x, bounds.y, bounds.width, bounds.height));
            if (node instanceof Host host) {
                json.put("useIpAsName", host.isUseIPAsName());
                json.put("useMacAsName", host.isUseMACAsName());
            }
            // Drawn as a cloud (the Internet in the examples): JSwitchKonfiguration's check box.
            if (node instanceof filius.hardware.knoten.Switch networkSwitch) json.put("cloud", networkSwitch.isCloud());
            List<Object> ports = new ArrayList<>();
            if (node instanceof InternetKnoten internet) {
                List<NetzwerkInterface> nics = internet.getNetzwerkInterfaces();
                for (int index = 0; index < nics.size(); index++) {
                    NetzwerkInterface nic = nics.get(index);
                    Map<String, Object> port = new LinkedHashMap<>();
                    port.put("ip", nic.getIp());
                    port.put("mask", nic.getSubnetzMaske());
                    // Random unless the file has one; see read().
                    port.put("mac", nic.getMac());
                    port.put("gateway", nic.getGateway());
                    port.put("dns", nic.getDns());
                    port.put("wireless", nic.isWireless());
                    ports.add(port);
                    if (nic.getPort() != null) portOwners.put(nic.getPort(), new int[] { nodeIndex, index });
                }
            } else if (node instanceof LokalerKnoten local) {
                List<Port> attachedPorts = local.getAnschluesse();
                for (int index = 0; index < attachedPorts.size(); index++) {
                    ports.add(Map.of());
                    portOwners.put(attachedPorts.get(index), new int[] { nodeIndex, index });
                }
            }
            json.put("ports", ports);
            json.put("system", systemSoftware(node));
            nodeList.add(json);
        }

        List<Object> cableList = new ArrayList<>();
        for (GUIKabelItem item : cables) {
            Kabel cable = item.getDasKabel();
            Map<String, Object> json = new LinkedHashMap<>();
            List<Object> ends = new ArrayList<>();
            Port[] cablePorts = cable == null ? null : cable.getAnschluesse();
            if (cablePorts != null) {
                for (Port port : cablePorts) {
                    int[] owner = port == null ? null : portOwners.get(port);
                    ends.add(owner == null ? null : List.of(owner[0], owner[1]));
                }
            }
            json.put("ends", ends);
            json.put("wireless", cable != null && cable.getWireless());
            // The nodes the editor draws the cable between (JCablePanel).
            JCablePanel panel = item.getKabelpanel();
            json.put("panel", panel == null ? null
                    : Arrays.asList(indexOf(nodes, panel.getZiel1()), indexOf(nodes, panel.getZiel2())));
            cableList.add(json);
        }

        List<Object> docList = new ArrayList<>();
        for (GUIDocuItem item : docs) {
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("type", item.getType());
            json.put("text", item.getText());
            json.put("bounds", List.of(item.getX(), item.getY(), item.getWidth(), item.getHeight()));
            Color color = item.getColor();
            json.put("color", color == null ? null : List.of(color.getRed(), color.getGreen(), color.getBlue(), color.getAlpha()));
            Font font = item.getFont();
            json.put("font", font == null ? null : List.of(font.getName(), font.getSize(), font.getStyle()));
            docList.add(json);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("success", success);
        result.put("nodes", nodeList);
        result.put("cables", cableList);
        result.put("documentation", docList);
        return result;
    }

    /** The settings of a node's system software the topology layer reads. */
    static Map<String, Object> systemSoftware(Knoten node) {
        Map<String, Object> json = new LinkedHashMap<>();
        SystemSoftware software = node.getSystemSoftware();
        if (software instanceof SwitchFirmware firmware) {
            json.put("ssid", firmware.getSSID());
            json.put("retentionTime", firmware.getRetentionTime());
        }
        if (software instanceof Betriebssystem system) json.put("ssid", system.getSsid());
        if (software instanceof VermittlungsrechnerBetriebssystem system) json.put("ripEnabled", system.isRipEnabled());
        if (software instanceof InternetKnotenBetriebssystem system) {
            List<Object> routes = new ArrayList<>();
            if (system.getWeiterleitungstabelle() != null && system.getWeiterleitungstabelle().getManuelleTabelle() != null) {
                for (String[] route : system.getWeiterleitungstabelle().getManuelleTabelle()) {
                    routes.add(route == null ? null : Arrays.asList(route));
                }
            }
            json.put("manualRoutes", routes);
            json.put("fileSystem", system.getDateisystem() == null ? null : fileTree(system.getDateisystem().getRoot()));
            if (system instanceof Betriebssystem) json.put("applications", applications(system));
            json.put("dhcpClient", system.isDHCPKonfiguration());
            json.put("ipForwardingEnabled", system.isIpForwardingEnabled());
            DHCPServer server = system.getDHCPServer();
            if (server != null) {
                Map<String, Object> dhcp = new LinkedHashMap<>();
                dhcp.put("aktiv", server.isAktiv());
                dhcp.put("untergrenze", server.getUntergrenze());
                dhcp.put("obergrenze", server.getObergrenze());
                dhcp.put("gatewayip", server.getGatewayip());
                dhcp.put("dnsserverip", server.getDnsserverip());
                dhcp.put("ownSettings", server.isOwnSettings());
                dhcp.put("staticAssignedAddresses", server.getStaticAssignedAddresses());
                json.put("dhcpServer", dhcp);
            }
        }
        if (software instanceof GatewayFirmware firmware) {
            List<Object> rows = new ArrayList<>();
            if (firmware.getStaticNAT() != null) {
                for (String[] row : firmware.getStaticNAT()) rows.add(row == null ? null : Arrays.asList(row));
            }
            json.put("staticNAT", rows);
        }
        if (software instanceof ModemFirmware firmware) {
            Map<String, Object> modem = new LinkedHashMap<>();
            modem.put("mode", firmware.getMode());
            modem.put("port", firmware.getPort());
            modem.put("ipAdresse", firmware.getIpAdresse());
            json.put("modem", modem);
        }
        Firewall firewall = software instanceof VermittlungsrechnerBetriebssystem system ? system.holeFirewall()
                : software instanceof GatewayFirmware firmware ? firmware.holeFirewall() : null;
        if (firewall != null) {
            Map<String, Object> settings = new LinkedHashMap<>();
            settings.put("activated", firewall.isActivated());
            settings.put("defaultPolicy", (int) firewall.getDefaultPolicy());
            settings.put("dropICMP", firewall.getDropICMP());
            settings.put("filterSYNSegmentsOnly", firewall.getFilterSYNSegmentsOnly());
            settings.put("filterUdp", firewall.getFilterUdp());
            settings.put("rules", firewallRules(firewall));
            json.put("firewall", settings);
        }
        return json;
    }

    /** A firewall's rules, each as source, masks, destination, port, protocol and action. */
    static List<Object> firewallRules(Firewall firewall) {
        List<Object> rules = new ArrayList<>();
        for (FirewallRule rule : firewall.getRuleset()) {
            rules.add(Arrays.asList(rule.srcIP, rule.srcMask, rule.destIP, rule.destMask, rule.port,
                    (int) rule.protocol, (int) rule.action));
        }
        return rules;
    }

    /**
     * The installed applications of a PC or notebook, by key: the class, and
     * the settings the topology layer reads. E-mail: the server's accounts as
     * the file's bean list has them and as kontenLaden() reads them from
     * /mailserver/konten.txt (what Java uses from the start of a simulation);
     * the client's folders and address book, and the account laden() reads
     * from /konten.txt when its window opens.
     */
    static List<Object> applications(InternetKnotenBetriebssystem system) {
        List<Object> result = new ArrayList<>();
        Map<String, Anwendung> installed = new TreeMap<>(system.getInstallierteAnwendungen());
        for (Map.Entry<String, Anwendung> entry : installed.entrySet()) {
            Anwendung application = entry.getValue();
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("key", entry.getKey());
            json.put("class", application == null ? null : application.getClass().getName());
            // Whether it runs on the system software of its own node.
            json.put("onItsSystem", application != null && application.getSystemSoftware() == system);
            if (application instanceof ServerAnwendung server) {
                json.put("aktiv", server.isAktiv());
                json.put("port", server.getPort());
            }
            if (application instanceof ClientBaustein client) {
                json.put("zielIPAdresse", client.getZielIPAdresse());
                json.put("zielPort", client.getZielPort());
            }
            if (application instanceof DNSServer dns) json.put("recursiveResolutionEnabled", dns.isRecursiveResolutionEnabled());
            if (application instanceof WebServer web) json.put("useVHost", web.isUseVHost());
            if (application instanceof PeerToPeerAnwendung peer) json.put("maxTeilnehmerZahl", peer.getMaxTeilnehmerZahl());
            if (application instanceof EmailServer mail) {
                json.put("aktiv", mail.isAktiv());
                json.put("mailDomain", mail.getMailDomain());
                json.put("beanAccounts", emailAccounts(mail.getListeBenutzerkonten()));
                boolean hasFile = system.getDateisystem().holeDatei("/mailserver/konten.txt") != null;
                Object fileAccounts = null;
                if (hasFile) {
                    try {
                        mail.kontenLaden();
                        fileAccounts = emailAccounts(mail.getListeBenutzerkonten());
                    } catch (RuntimeException error) {
                        fileAccounts = "!" + error.getClass().getSimpleName();
                    }
                }
                json.put("fileAccounts", fileAccounts);
            }
            if (application instanceof EmailAnwendung mail) {
                json.put("received", emails(mail.getEmpfangeneNachrichten()));
                json.put("sent", emails(mail.getGesendeteNachrichten()));
                json.put("drafts", emails(mail.getErstellteNachrichten()));
                List<Object> contacts = new ArrayList<>();
                for (Kontakt contact : mail.getAdressbuch()) {
                    contacts.add(Arrays.asList(contact.getName(), contact.getVorname(), contact.getStrasse(),
                            contact.getHausnr(), contact.getPlz(), contact.getWohnort(), contact.getEmail(),
                            contact.getTelefon()));
                }
                json.put("addressBook", contacts);
                try {
                    mail.laden();
                    Map<String, EmailKonto> accounts = mail.holeKontoListe();
                    json.put("fileAccount", accounts.isEmpty() ? null : emailAccounts(new ArrayList<>(accounts.values())).get(0));
                } catch (RuntimeException error) {
                    json.put("fileAccount", "!" + error.getClass().getSimpleName());
                }
            }
            if (application instanceof Firewall firewall) {
                json.put("activated", firewall.isActivated());
                json.put("defaultPolicy", (int) firewall.getDefaultPolicy());
                json.put("dropICMP", firewall.getDropICMP());
                json.put("filterSYNSegmentsOnly", firewall.getFilterSYNSegmentsOnly());
                json.put("filterUdp", firewall.getFilterUdp());
                json.put("rules", firewallRules(firewall));
            }
            result.add(json);
        }
        return result;
    }

    static List<Object> emailAccounts(List<EmailKonto> accounts) {
        List<Object> result = new ArrayList<>();
        for (EmailKonto account : accounts) {
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("benutzername", account.getBenutzername());
            json.put("passwort", account.getPasswort());
            json.put("nachname", account.getNachname());
            json.put("vorname", account.getVorname());
            json.put("emailAdresse", account.getEmailAdresse());
            json.put("pop3server", account.getPop3server());
            json.put("pop3port", account.getPop3port());
            json.put("smtpserver", account.getSmtpserver());
            json.put("smtpport", account.getSmtpport());
            json.put("nachrichten", emails(account.getNachrichten()));
            result.add(json);
        }
        return result;
    }

    static List<Object> emails(List<Email> emails) {
        List<Object> result = new ArrayList<>();
        for (Email email : emails) {
            Map<String, Object> json = new LinkedHashMap<>();
            json.put("absender", address(email.getAbsender()));
            json.put("empfaenger", addresses(email.getEmpfaenger()));
            json.put("cc", addresses(email.getCc()));
            json.put("bcc", addresses(email.getBcc()));
            json.put("betreff", email.getBetreff());
            json.put("text", email.getText());
            json.put("dateReceived", email.getDateReceived());
            json.put("neu", email.getNeu());
            json.put("delete", email.getDelete());
            json.put("versendet", email.isVersendet());
            result.add(json);
        }
        return result;
    }

    /**
     * Older files keep recipients as strings: the list is typed, but the
     * decoder does not check, so an element may be a String. With it, how
     * Java's own AddressEntry(String) reads it.
     */
    static List<Object> addresses(List<AddressEntry> entries) {
        List<Object> result = new ArrayList<>();
        for (Object entry : entries) {
            if (entry == null) result.add(null);
            else result.add(entry instanceof AddressEntry address ? address(address)
                    : Arrays.asList("string", entry.toString(), address(new AddressEntry(entry.toString()))));
        }
        return result;
    }

    static List<Object> address(AddressEntry entry) {
        return entry == null ? null : Arrays.asList(entry.getName(), entry.getMailAddress());
    }

    /**
     * A file system tree: a directory is a node whose user object is its name,
     * a file one whose user object is a Datei. Contents as SHA-256 and length
     * of their UTF-8 bytes, to keep the reference small.
     */
    static Map<String, Object> fileTree(javax.swing.tree.DefaultMutableTreeNode node) {
        Map<String, Object> json = new LinkedHashMap<>();
        Object user = node.getUserObject();
        if (user instanceof Datei file) {
            json.put("file", file.getName());
            json.put("type", file.getDateiTyp());
            String content = file.getDateiInhalt();
            json.put("length", content == null ? null : content.length());
            json.put("sha256", content == null ? null : sha256(content));
        } else if (user == null || user instanceof String) {
            json.put("directory", user);
        } else {
            json.put("userObject", user.getClass().getName());
        }
        List<Object> children = new ArrayList<>();
        for (int index = 0; index < node.getChildCount(); index++) {
            children.add(fileTree((javax.swing.tree.DefaultMutableTreeNode) node.getChildAt(index)));
        }
        json.put("children", children);
        return json;
    }

    static String sha256(String text) {
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte value : digest) hex.append(String.format("%02x", value));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** Just enough JSON: maps, lists, strings, numbers, booleans, null. */
    static final class Json {
        static String write(Object value, String indent) {
            if (value == null) return "null";
            if (value instanceof String text) return quote(text);
            if (value instanceof Number || value instanceof Boolean) return value.toString();
            String inner = indent + "  ";
            if (value instanceof Map<?, ?> map) {
                if (map.isEmpty()) return "{}";
                StringBuilder out = new StringBuilder("{\n");
                int count = 0;
                for (Map.Entry<?, ?> entry : map.entrySet()) {
                    out.append(inner).append(quote(entry.getKey().toString())).append(": ")
                            .append(write(entry.getValue(), inner));
                    out.append(++count < map.size() ? ",\n" : "\n");
                }
                return out.append(indent).append("}").toString();
            }
            if (value instanceof List<?> list) {
                if (list.isEmpty()) return "[]";
                StringBuilder out = new StringBuilder("[\n");
                for (int index = 0; index < list.size(); index++) {
                    out.append(inner).append(write(list.get(index), inner));
                    out.append(index + 1 < list.size() ? ",\n" : "\n");
                }
                return out.append(indent).append("]").toString();
            }
            throw new IllegalArgumentException("not JSON: " + value.getClass());
        }

        static String quote(String text) {
            StringBuilder out = new StringBuilder("\"");
            for (char c : text.toCharArray()) {
                switch (c) {
                    case '"' -> out.append("\\\"");
                    case '\\' -> out.append("\\\\");
                    case '\n' -> out.append("\\n");
                    case '\r' -> out.append("\\r");
                    case '\t' -> out.append("\\t");
                    default -> {
                        if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                        else out.append(c);
                    }
                }
            }
            return out.append('"').toString();
        }
    }
}
