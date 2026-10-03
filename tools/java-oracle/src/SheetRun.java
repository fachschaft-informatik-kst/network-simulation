// Types into FILIUS' own settings panels (JHostKonfiguration,
// JSwitchKonfiguration, JModemKonfiguration, JVermittlungsrechnerKonfiguration,
// JGatewayConfiguration) and lets them take the text as
// they do when a field loses the focus (aenderungenAnnehmen), then writes,
// for each case, whether the panel marked the text red while typing, what the
// device holds afterwards and what the field shows then (updateAttribute):
// the reference for the editor's device sheet (packages/doc/test/sheet.test.ts).
// Each case starts from a new device ("start": the field's value then). The cases file is ASCII, with
// Java-style unicode escapes (backslash, u, four hex digits) for anything
// else, one case a line:
//
//   <host|switch|modem|router|homeRouter> <field> <text>    the text may be empty
//
// Fields: host name, ip, mask, gateway, dns; switch name, ssid, retention;
// modem name, port; router name, ip, mask (its first interface), gateway;
// homeRouter name, gateway, wanIp, wanMask, lanIp, lanMask. A field without
// a check method of its own is marked as its key listener marks it (the
// pattern). After the cases, a few flows ("flows"): a host's name while it
// shows its address or MAC address, DHCP switched on while the device's own
// DHCP server runs; then a router's forwarding table as Java shows it
// (Weiterleitungstabelle.holeTabelle, "tables") and its rows edited in the
// panel's table (JWeiterleitungsTabelle, "edits").
//
// Usage: java -cp filius.jar:lib/*:classes SheetRun <cases txt> <output json>

import filius.gui.GUIContainer;
import filius.gui.netzwerksicht.JKonfiguration;
import filius.gui.netzwerksicht.JWeiterleitungsTabelle;
import filius.hardware.NetzwerkInterface;
import filius.hardware.knoten.Gateway;
import filius.hardware.knoten.Host;
import filius.hardware.knoten.Modem;
import filius.hardware.knoten.Rechner;
import filius.hardware.knoten.Switch;
import filius.hardware.knoten.Vermittlungsrechner;
import filius.rahmenprogramm.EingabenUeberpruefung;
import filius.software.system.Betriebssystem;
import filius.software.system.GatewayFirmware;
import filius.software.system.InternetKnotenBetriebssystem;
import filius.software.system.ModemFirmware;
import filius.software.system.SwitchFirmware;
import filius.software.system.VermittlungsrechnerBetriebssystem;
import filius.software.vermittlungsschicht.Weiterleitungstabelle;

import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import javax.swing.JCheckBox;
import javax.swing.JTextField;

public class SheetRun {
    /** A private field of a panel; "name#i" is the i-th of an array. */
    static Object get(Object panel, String name) throws Exception {
        String[] parts = name.split("#");
        Field field = panel.getClass().getDeclaredField(parts[0]);
        field.setAccessible(true);
        Object value = field.get(panel);
        return parts.length == 1 ? value : ((Object[]) value)[Integer.parseInt(parts[1])];
    }

    static void call(Object panel, String name) throws Exception {
        Method method = panel.getClass().getDeclaredMethod(name);
        method.setAccessible(true);
        method.invoke(panel);
    }

    /** The panel's field, its check (the method its key listener calls) or else the pattern its key listener checks, per device and field. */
    static final Map<String, String[]> FIELDS = new LinkedHashMap<>();
    static {
        FIELDS.put("host name", new String[] { "name", null, null });
        FIELDS.put("host ip", new String[] { "ipAdresse", "checkIpAddress", null });
        FIELDS.put("host mask", new String[] { "netzmaske", "checkNetmask", null });
        FIELDS.put("host gateway", new String[] { "gateway", "checkGatewayAddress", null });
        FIELDS.put("host dns", new String[] { "dns", "checkDnsAddress", null });
        FIELDS.put("switch name", new String[] { "name", null, null });
        FIELDS.put("switch ssid", new String[] { "ssid", "checkSSID", null });
        FIELDS.put("switch retention", new String[] { "retentionTime", "checkRetentionTime", null });
        FIELDS.put("modem name", new String[] { "name", null, null });
        FIELDS.put("modem port", new String[] { "tfPort", null, null });
        FIELDS.put("router name", new String[] { "name", null, null });
        FIELDS.put("router ip", new String[] { "ipAdressen#0", null, "ip" });
        FIELDS.put("router mask", new String[] { "netzmasken#0", null, "mask" });
        FIELDS.put("router gateway", new String[] { "gateway", null, "ip" });
        FIELDS.put("homeRouter name", new String[] { "name", null, null });
        FIELDS.put("homeRouter gateway", new String[] { "gatewayName", null, "ip" });
        FIELDS.put("homeRouter wanIp", new String[] { "ipAddressWANPort", null, "ip" });
        FIELDS.put("homeRouter wanMask", new String[] { "netmaskWANPort", null, "mask" });
        FIELDS.put("homeRouter lanIp", new String[] { "ipAddressLANPort", null, "ip" });
        FIELDS.put("homeRouter lanMask", new String[] { "netmaskLANPort", null, "mask" });
    }

    static Pattern pattern(String name) {
        return name.equals("ip") ? EingabenUeberpruefung.musterIpAdresse : EingabenUeberpruefung.musterSubNetz;
    }

    static String stored(Object device, String key) {
        if (device instanceof Host) {
            Host host = (Host) device;
            Betriebssystem os = (Betriebssystem) host.getSystemSoftware();
            switch (key) {
                case "host name": return host.getName();
                case "host ip": return os.primaryIPAdresse();
                case "host mask": return os.primarySubnetMask();
                case "host gateway": return os.getStandardGateway();
                case "host dns": return os.getDNSServer();
            }
        } else if (device instanceof Switch) {
            Switch sw = (Switch) device;
            SwitchFirmware firmware = (SwitchFirmware) sw.getSystemSoftware();
            switch (key) {
                case "switch name": return sw.getName();
                case "switch ssid": return firmware.getSSID();
                case "switch retention": return Long.toString(firmware.getRetentionTime());
            }
        } else if (device instanceof Vermittlungsrechner) {
            Vermittlungsrechner router = (Vermittlungsrechner) device;
            NetzwerkInterface first = router.getNetzwerkInterfaces().get(0);
            switch (key) {
                case "router name": return router.getName();
                case "router ip": return first.getIp();
                case "router mask": return first.getSubnetzMaske();
                case "router gateway": return ((InternetKnotenBetriebssystem) router.getSystemSoftware()).getStandardGateway();
            }
        } else if (device instanceof Gateway) {
            Gateway home = (Gateway) device;
            switch (key) {
                case "homeRouter name": return home.getName();
                case "homeRouter gateway": return ((InternetKnotenBetriebssystem) home.getSystemSoftware()).getStandardGateway();
                case "homeRouter wanIp": return home.holeWANInterface().getIp();
                case "homeRouter wanMask": return home.holeWANInterface().getSubnetzMaske();
                case "homeRouter lanIp": return home.holeLANInterface().getIp();
                case "homeRouter lanMask": return home.holeLANInterface().getSubnetzMaske();
            }
        } else if (device instanceof Modem) {
            Modem modem = (Modem) device;
            switch (key) {
                case "modem name": return modem.getName();
                case "modem port": return Integer.toString(((ModemFirmware) modem.getSystemSoftware()).getPort());
            }
        }
        throw new IllegalArgumentException(key);
    }

    /** A new device; a host with a gateway and a DNS server, a switch with a known SSID, so that what a case leaves alone shows. */
    static Object device(String kind) {
        switch (kind) {
            case "host": {
                Rechner host = new Rechner();
                Betriebssystem os = (Betriebssystem) host.getSystemSoftware();
                os.setStandardGateway("192.168.0.254");
                os.setDNSServer("192.168.0.253");
                return host;
            }
            case "switch": {
                Switch sw = new Switch();
                ((SwitchFirmware) sw.getSystemSoftware()).setSSID("Start");
                return sw;
            }
            case "modem": return new Modem();
            case "router": {
                Vermittlungsrechner router = new Vermittlungsrechner();
                router.setzeAnzahlAnschluesse(2);
                ((InternetKnotenBetriebssystem) router.getSystemSoftware()).setStandardGateway("192.168.0.254");
                return router;
            }
            case "homeRouter": {
                Gateway home = new Gateway();
                ((InternetKnotenBetriebssystem) home.getSystemSoftware()).setStandardGateway("192.168.0.254");
                return home;
            }
        }
        throw new IllegalArgumentException(kind);
    }

    /** A router's forwarding table (Weiterleitungstabelle.holeTabelle) with its manual flags. */
    static List<Object> table(String[] interfaces, String gateway, String[][] manual) {
        Vermittlungsrechner router = new Vermittlungsrechner();
        router.setzeAnzahlAnschluesse(interfaces.length / 2);
        for (int i = 0; i < interfaces.length / 2; i++) {
            router.getNetzwerkInterfaces().get(i).setIp(interfaces[2 * i]);
            router.getNetzwerkInterfaces().get(i).setSubnetzMaske(interfaces[2 * i + 1]);
        }
        VermittlungsrechnerBetriebssystem os = (VermittlungsrechnerBetriebssystem) router.getSystemSoftware();
        os.setStandardGateway(gateway);
        Weiterleitungstabelle table = os.getWeiterleitungstabelle();
        for (String[] row : manual) table.addManuellenEintrag(row[0], row[1], row[2], row[3]);
        List<Object> rows = new ArrayList<>();
        List<String[]> entries = table.holeTabelle();
        List<Boolean> flags = table.holeManuelleEintraegeFlags();
        for (int i = 0; i < entries.size(); i++) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("cells", Arrays.asList(entries.get(i)));
            row.put("manual", flags.get(i));
            rows.add(row);
        }
        return rows;
    }

    /**
     * Steps in the panel's table of a router with one manual row, only the
     * manual rows shown: {"<column>", text} sets a cell of the first row,
     * {"N<column>", text} of the last row, {"new"} adds a row, {"remove"}
     * removes the first; each step taken as the table takes it. The manual
     * rows afterwards (and the rows shown, when asked).
     */
    static Map<String, Object> edit(String[][] steps, boolean shown) throws Exception {
        Vermittlungsrechner router = new Vermittlungsrechner();
        router.setzeAnzahlAnschluesse(2);
        VermittlungsrechnerBetriebssystem os = (VermittlungsrechnerBetriebssystem) router.getSystemSoftware();
        os.getWeiterleitungstabelle().addManuellenEintrag("172.16.0.0", "255.255.0.0", "192.168.0.2", "192.168.0.10");
        JKonfiguration panel = JKonfiguration.getInstance(router);
        JWeiterleitungsTabelle table = (JWeiterleitungsTabelle) get(panel, "weiterleitungstabelle");
        table.setzeAlleEintraegeAnzeigen(false);
        table.updateAttribute();
        for (String[] step : steps) {
            if (step[0].equals("new")) {
                table.neuerEintrag();
            } else if (step[0].equals("remove")) {
                table.setRowSelectionInterval(0, 0);
                table.markiertenEintragLoeschen();
            } else {
                boolean last = step[0].startsWith("N");
                int column = Integer.parseInt(last ? step[0].substring(1) : step[0]);
                table.setValueAt(step[1], last ? table.getRowCount() - 1 : 0, column);
                table.aenderungenAnnehmen();
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        List<Object> rows = new ArrayList<>();
        for (String[] row : os.getWeiterleitungstabelle().getManuelleTabelle()) rows.add(Arrays.asList(row));
        result.put("manual", rows);
        if (shown) result.put("rowsShown", table.getRowCount());
        return result;
    }

    public static void main(String[] args) throws Exception {
        // FILIUS' window keeps the JVM alive: end it on any failure too.
        try {
            run(args);
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.exit(0);
    }

    static void run(String[] args) throws Exception {
        GUIContainer.getGUIContainer();
        List<Object> cases = new ArrayList<>();
        for (String line : Files.readAllLines(Path.of(args[0]), StandardCharsets.US_ASCII)) {
            if (line.isEmpty() || line.startsWith("#")) continue;
            String[] words = line.split(" ", 3);
            String key = words[0] + " " + words[1];
            String text = words.length < 3 ? "" : IpCheckCases.unescape(words[2]);
            String[] names = FIELDS.get(key);
            if (names == null) throw new IllegalArgumentException(line);
            Object device = device(words[0]);
            String start = stored(device, key);
            JKonfiguration panel = JKonfiguration.getInstance((filius.hardware.Hardware) device);
            JTextField field = (JTextField) get(panel, names[0]);
            field.setText(text);
            boolean marked = false;
            if (names[1] != null) {
                call(panel, names[1]);
                marked = field.getForeground().equals(EingabenUeberpruefung.farbeFalsch);
            } else if (names[2] != null) {
                marked = !panel.ueberpruefen(pattern(names[2]), field);
            }
            // A panel that throws is part of the measurement ("error").
            String error = null;
            try {
                call(panel, "aenderungenAnnehmen");
                panel.updateAttribute();
            } catch (java.lang.reflect.InvocationTargetException thrown) {
                error = thrown.getCause().getClass().getSimpleName();
            } catch (RuntimeException thrown) {
                error = thrown.getClass().getSimpleName();
            }
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("device", words[0]);
            result.put("field", words[1]);
            result.put("input", text);
            result.put("start", start);
            result.put("marked", marked);
            result.put("stored", stored(device, key));
            result.put("shown", field.getText());
            if (error != null) result.put("error", error);
            cases.add(result);
        }

        Map<String, Object> flows = new LinkedHashMap<>();
        // The MAC address as name, then another field taken: what becomes of the name?
        for (String box : new String[] { "useMacAsName", "useIpAsName" }) {
            Rechner host = new Rechner();
            host.setName("PC-A");
            JKonfiguration panel = JKonfiguration.getInstance(host);
            ((JCheckBox) get(panel, box)).setSelected(true);
            call(panel, "aendereAnzeigeName");
            ((JTextField) get(panel, "gateway")).setText("192.168.0.1");
            call(panel, "aenderungenAnnehmen");
            ((JCheckBox) get(panel, box)).setSelected(false);
            call(panel, "aendereAnzeigeName");
            flows.put(box + "ThenOff", host.getName());
        }
        // DHCP for the configuration while the host's own DHCP server is on.
        {
            Rechner host = new Rechner();
            Betriebssystem os = (Betriebssystem) host.getSystemSoftware();
            os.getDHCPServer().setAktiv(true);
            JKonfiguration panel = JKonfiguration.getInstance(host);
            ((JCheckBox) get(panel, "dhcp")).setSelected(true);
            call(panel, "aenderungenAnnehmen");
            flows.put("dhcpClientStopsServer", !os.getDHCPServer().isAktiv());
            flows.put("dhcpClient", os.isDHCPKonfiguration());
        }
        // The same on a home router (its WAN card).
        {
            Gateway home = new Gateway();
            GatewayFirmware firmware = (GatewayFirmware) home.getSystemSoftware();
            firmware.getDHCPServer().setAktiv(true);
            JKonfiguration panel = JKonfiguration.getInstance(home);
            ((JCheckBox) get(panel, "dhcp")).setSelected(true);
            call(panel, "aenderungenAnnehmen");
            flows.put("homeRouterDhcpClientStopsServer", !firmware.getDHCPServer().isAktiv());
            flows.put("homeRouterDhcpClient", firmware.isDHCPKonfiguration());
        }

        // Forwarding tables: two interfaces, a gateway, manual rows.
        Map<String, Object> tables = new LinkedHashMap<>();
        String[][] manual = { { "172.16.0.0", "255.255.0.0", "192.168.1.2", "192.168.1.1" }, { "010.020.0.0", "255.255.0.0", "10.0.0.2", "10.0.0.1" } };
        tables.put("gatewayInSecondNetwork", table(new String[] { "10.0.0.1", "255.0.0.0", "192.168.1.1", "255.255.255.0" }, "192.168.1.254", manual));
        tables.put("gatewayInNoNetwork", table(new String[] { "10.0.0.1", "255.0.0.0", "192.168.1.1", "255.255.255.0" }, "172.30.0.1", manual));
        tables.put("gatewayInBothNetworks", table(new String[] { "10.0.0.1", "255.0.0.0", "10.1.0.1", "255.255.0.0" }, "10.1.0.254", new String[0][]));
        tables.put("noGateway", table(new String[] { "10.0.0.1", "255.0.0.0", "192.168.1.1", "255.255.255.0" }, "", manual));
        tables.put("threeInterfaces", table(new String[] { "10.0.0.1", "255.0.0.0", "192.168.1.1", "255.255.255.0", "172.16.5.1", "255.255.0.0" }, "10.0.0.254", new String[0][]));

        // The panel's table: a manual row edited, a new row, a row removed (only the manual rows shown).
        Map<String, Object> edits = new LinkedHashMap<>();
        edits.put("invalidCell", edit(new String[][] { { 0 + "", "abc" } }, false));
        edits.put("emptyCell", edit(new String[][] { { 0 + "", "" } }, false));
        edits.put("leadingZeros", edit(new String[][] { { 0 + "", "010.0.0.0" } }, false));
        edits.put("dottedTwice", edit(new String[][] { { 0 + "", "10..0.0" } }, false));
        edits.put("maskCell", edit(new String[][] { { 1 + "", "255.0.255.0" } }, false));
        edits.put("newRowThreeCells", edit(new String[][] { { "new" }, { "N0", "10.9.0.0" }, { "N1", "255.255.0.0" }, { "N2", "10.0.0.9" } }, false));
        edits.put("newRowFourCells", edit(new String[][] { { "new" }, { "N0", "10.9.0.0" }, { "N1", "255.255.0.0" }, { "N2", "10.0.0.9" }, { "N3", "10.0.0.1" } }, false));
        edits.put("newRowInvalidCell", edit(new String[][] { { "new" }, { "N0", "10.9.0.0" }, { "N1", "255.255.0.0" }, { "N2", "10.0.0.9" }, { "N3", "10..0.0.1" } }, false));
        edits.put("newRowTwice", edit(new String[][] { { "new" }, { "new" } }, true));
        edits.put("removeRow", edit(new String[][] { { "remove" } }, false));

        Map<String, Object> output = new LinkedHashMap<>();
        output.put("cases", cases);
        output.put("flows", flows);
        output.put("tables", tables);
        output.put("edits", edits);
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write((FlsOracle.Json.write(output, "") + "\n").getBytes(StandardCharsets.UTF_8));
        }
        System.out.println("sheet cases: " + cases.size());
    }
}
