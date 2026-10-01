// Runs one of FILIUS' own example files (corpus/java-examples) in Java FILIUS,
// loaded and started as FILIUS opens and starts it (ScenarioNetwork.fromFile),
// plays a story on it and records every frame each card saw, the capture's
// tables, the story's calls and each host's addresses at the end.
//
//   ExampleRun <file.fls> <story> <milliseconds> <out.json>
//
// The stories:
//   routing   internetwork_komplett: Notebook 1.10 pings Webserver 5.10 across
//             three routers; then Notebook 1.11, which has no gateway
//   dhcp      einfaches_rechnernetz_komplett: four notebooks get addresses
//             from the server
//   dns       dns_server: the notebook asks its DNS server (recursive) for
//             www.filius.de, then for the mail server of filius.de
//   nat       nat_with_mapped_port: Notebook 1.10 (behind Heimrouter Paul)
//             pings Webserver www.jupiter.de, then Heimrouter Vincent's WAN
//             address
//   firewall  Internet_Komplett_…_DE: when the DHCP clients have their
//             addresses (8 s), iPad 1 (its network dropped by the firewall,
//             which leaves ICMP to its own switch) pings mail.gmx.de, then
//             the first Notebook (accepted), then mail.gmx.de pings the
//             firewall's WAN address. Targets with one shortest RIP path
//             each: where two are equal, Java takes whichever its threads
//             learn first

import filius.hardware.knoten.Knoten;
import filius.software.dns.Resolver;
import filius.software.rip.RIPRoute;
import filius.software.rip.RIPTable;
import filius.software.system.VermittlungsrechnerBetriebssystem;
import filius.software.system.InternetKnotenBetriebssystem;
import filius.software.vermittlungsschicht.IcmpPaket;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class ExampleRun {
    static ScenarioNetwork network;
    static final List<Object[]> events = new ArrayList<>();
    /** Every change of a RIP router's table: time, router, table. */
    static final List<Object[]> ripChanges = new ArrayList<>();
    static final Map<String, String> lastTables = new java.util.HashMap<>();

    /** A RIP router's table as one line: `network/mask gateway interface hops; …`, in its order. */
    static String tableText(RIPTable table) {
        StringBuilder text = new StringBuilder();
        synchronized (table) {
            for (RIPRoute route : table.routes) {
                if (text.length() > 0) text.append("; ");
                text.append(route.getNetAddress()).append('/').append(route.getNetMask()).append(' ').append(route.getGateway())
                    .append(' ').append(route.getInterfaceIpAddress()).append(' ').append(route.hops);
            }
        }
        return text.toString();
    }

    static synchronized void pollTables() {
        for (Map.Entry<String, Knoten> entry : network.nodes.entrySet()) {
            if (!(entry.getValue().getSystemSoftware() instanceof VermittlungsrechnerBetriebssystem)) continue;
            RIPTable table = ((VermittlungsrechnerBetriebssystem) entry.getValue().getSystemSoftware()).getRIPTable();
            if (table == null) continue;
            String text = tableText(table);
            if (!text.equals(lastTables.get(entry.getKey()))) {
                lastTables.put(entry.getKey(), text);
                ripChanges.add(new Object[] { System.currentTimeMillis() - network.start, entry.getKey(), text });
            }
        }
    }

    static synchronized void event(String what) {
        events.add(new Object[] { System.currentTimeMillis() - network.start, what });
    }

    interface Call {
        String run() throws Exception;
    }

    static void call(String label, Call call) {
        event(label + " called");
        try {
            event(label + " returned " + call.run());
        } catch (Exception e) {
            event(label + " failed " + e.getClass().getSimpleName());
        }
    }

    static String icmp(IcmpPaket packet) {
        return packet == null ? "null" : "ICMP " + packet.getIcmpType() + "/" + packet.getIcmpCode() + " from " + packet.getSender();
    }

    static void ping(String node, String target, int sequence) {
        call("sendProbe " + target, () -> icmp(network.system(node).holeICMP().sendProbe(target, 64, 1, sequence)));
    }

    static Resolver resolver(String node) {
        return network.system(node).holeDNSClient();
    }

    public static void main(String[] args) throws Exception {
        network = ScenarioNetwork.fromFile(args[0]);
        String story = args[1];
        long end = Long.parseLong(args[2]);
        network.start();
        Thread poller = new Thread(() -> {
            while (true) {
                pollTables();
                try {
                    Thread.sleep(2);
                } catch (InterruptedException e) {
                    return;
                }
            }
        });
        poller.setDaemon(true);
        poller.start();
        Thread.sleep(500);
        switch (story) {
            case "routing":
                ping("Notebook 1.10", "141.99.5.10", 1);
                ping("Notebook 1.11", "141.99.5.10", 2);
                break;
            case "dhcp":
                break;
            case "dns":
                call("holeIPAdresse www.filius.de", () -> resolver("Notebook").holeIPAdresse("www.filius.de"));
                call("holeIPAdresseMailServer filius.de", () -> resolver("Notebook").holeIPAdresseMailServer("filius.de"));
                break;
            case "nat":
                ping("Notebook 1.10", "141.99.4.10", 1);
                ping("Notebook 1.10", "141.99.5.10", 2);
                break;
            case "firewall":
                Thread.sleep(7500);
                ping("iPad 1", "130.100.200.25", 1);
                ping("Notebook", "130.100.200.25", 2);
                ping("mail.gmx.de (130.100.200.25)", "42.0.0.10", 3);
                break;
            default:
                throw new IllegalArgumentException("unknown story " + story);
        }
        long rest = network.start + end - System.currentTimeMillis();
        if (rest > 0) Thread.sleep(rest);

        ScenarioNetwork.Json out = new ScenarioNetwork.Json();
        out.open('{');
        network.writeFrames(out);
        network.writeDevices(out);
        // Every change of each RIP router's table (polled every 2 ms), as RipRun writes them.
        synchronized (ExampleRun.class) {
            out.key("ripTables").open('[');
            for (Object[] each : ripChanges) out.open('[').number((Long) each[0]).string((String) each[1]).string((String) each[2]).close(']');
            out.close(']');
        }
        synchronized (ExampleRun.class) {
            out.key("events").open('[');
            for (Object[] each : events) out.open('[').number((Long) each[0]).string((String) each[1]).close(']');
            out.close(']');
        }
        out.close('}');
        network.stop();
        ScenarioNetwork.write(args[3], out);
        System.exit(0);
    }
}
