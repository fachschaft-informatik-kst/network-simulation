// Runs a story on modem-lan's network in Java FILIUS (ScenarioNetwork): two
// networks joined by a pair of modems, a server and a client on localhost
// (ModemFirmware over a real TCP socket). Records every frame each card saw
// and when each call started and ended.
//
//   ModemRun <scenario.json> <story> <milliseconds> <out.json>
//
// 10.0.0.1 and 10.0.0.3 sit on a switch with the server modem; 10.0.0.2 is
// cabled straight to the client modem. The stories:
//   ping         the modems connected, 10.0.0.1 pings 10.0.0.2 twice
//   unconnected  the modems not connected, 10.0.0.1 pings 10.0.0.2: ARP
//                goes into the modem and no further

import filius.software.vermittlungsschicht.IcmpPaket;

import java.util.ArrayList;
import java.util.List;

public class ModemRun {
    static final String HOST = "00000000-0000-0000-0000-000000000401";

    static ScenarioNetwork network;
    static final List<Object[]> events = new ArrayList<>();

    interface Call {
        String run() throws Exception;
    }

    static synchronized void event(String what) {
        events.add(new Object[] { System.currentTimeMillis() - network.start, what });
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

    public static void main(String[] args) throws Exception {
        network = ScenarioNetwork.read(args[0]);
        String story = args[1];
        long end = Long.parseLong(args[2]);
        // Connected in the design, as one does with the settings panel's button before starting.
        if (!story.equals("unconnected")) network.connectModems();
        network.start();
        Thread.sleep(500);
        switch (story) {
            case "ping":
                call("sendProbe 10.0.0.2", () -> icmp(network.system(HOST).holeICMP().sendProbe("10.0.0.2", 64, 1, 1)));
                call("sendProbe 10.0.0.2", () -> icmp(network.system(HOST).holeICMP().sendProbe("10.0.0.2", 64, 1, 2)));
                break;
            case "unconnected":
                call("sendProbe 10.0.0.2", () -> icmp(network.system(HOST).holeICMP().sendProbe("10.0.0.2", 64, 1, 1)));
                break;
            default:
                throw new IllegalArgumentException("unknown story " + story);
        }
        long rest = network.start + end - System.currentTimeMillis();
        if (rest > 0) Thread.sleep(rest);

        ScenarioNetwork.Json out = new ScenarioNetwork.Json();
        out.open('{');
        network.writeFrames(out);
        synchronized (ModemRun.class) {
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
