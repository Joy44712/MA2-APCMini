// Akai APC Mini MK2 over MIDI: reads pads, keys and faders, drives the LEDs,
// and reconnects by itself when the device is unplugged and plugged back in.
import midi from "@julusian/midi";
import { CC_FADER, CC_MASTER } from "./layout.js";

const PORT_NAME = "APC mini mk2";
const SYSEX_HEAD = [0xf0, 0x47, 0x7f, 0x4f];
const RETRY_MS = 2000;
const PADS_PER_MESSAGE = 32;

export function createApc({ onNote, onFader, onConnect, onDisconnect }) {
  const input = new midi.Input();
  const output = new midi.Output();
  input.ignoreTypes(false, true, true); // keep SysEx: fader positions arrive that way
  let connected = false;
  let sent = new Map(); // LED key -> last value sent, so only changes go out
  let pending = new Map(); // pad note -> [r, g, b] waiting for flush()

  const findPort = (io) => {
    for (let i = 0; i < io.getPortCount(); i++) {
      if (io.getPortName(i).startsWith(PORT_NAME)) return i;
    }
    return -1;
  };

  input.on("message", (_dt, msg) => {
    const status = msg[0] & 0xf0;
    if (status === 0x90 || status === 0x80) {
      onNote(msg[1], status === 0x90 && msg[2] > 0);
    } else if (status === 0xb0 && msg[1] >= CC_FADER && msg[1] <= CC_MASTER) {
      onFader(msg[1] - CC_FADER, msg[2] / 127);
    } else if (msg[0] === 0xf0 && msg[4] === 0x61) {
      // Reply to the introduction message: current position of all nine faders.
      for (let i = 0; i < 9; i++) onFader(i, msg[7 + i] / 127, true);
    }
  });

  function send(bytes) {
    if (!connected) return;
    try {
      output.sendMessage(bytes);
    } catch {
      drop();
    }
  }

  function drop() {
    if (!connected) return;
    connected = false;
    try { input.closePort(); } catch {}
    try { output.closePort(); } catch {}
    onDisconnect();
  }

  function poll() {
    const inPort = findPort(input);
    const outPort = findPort(output);
    const present = inPort >= 0 && outPort >= 0;
    if (connected && !present) return drop();
    if (connected || !present) return;
    try {
      input.openPort(inPort);
      output.openPort(outPort);
    } catch {
      try { input.closePort(); } catch {}
      try { output.closePort(); } catch {}
      return; // another program holds the device; try again later
    }
    connected = true;
    sent = new Map();
    pending = new Map();
    send([...SYSEX_HEAD, 0x60, 0x00, 0x04, 0x00, 0x01, 0x00, 0x00, 0xf7]);
    onConnect();
  }

  const timer = setInterval(poll, RETRY_MS);
  poll();

  return {
    get connected() { return connected; },

    /** Light a pad (note 0-63) with an [r, g, b] colour, 0-255 each. Goes out on flush(). */
    setPad(note, rgb) {
      const key = rgb.join(",");
      if (sent.get(note) === key) return;
      sent.set(note, key);
      pending.set(note, rgb);
    },

    /**
     * Send the pad colours set since the last flush, many pads per message.
     * One message per pad floods the Windows MIDI driver during animations
     * and makes it drop the device.
     */
    flush() {
      const seven = (v) => [(v >> 7) & 0x7f, v & 0x7f];
      const pads = [...pending];
      pending = new Map();
      for (let i = 0; i < pads.length; i += PADS_PER_MESSAGE) {
        const data = pads.slice(i, i + PADS_PER_MESSAGE).flatMap(([note, rgb]) =>
          [note, note, ...seven(rgb[0]), ...seven(rgb[1]), ...seven(rgb[2])]);
        send([...SYSEX_HEAD, 0x24, ...seven(data.length), ...data, 0xf7]);
      }
    },

    /** Single-colour key: 0 off, 1 on, 2 blinking. */
    setKey(note, mode) {
      if (sent.get(note) === mode) return;
      sent.set(note, mode);
      send([0x90, note, mode]);
    },

    close() {
      clearInterval(timer);
      drop();
    },
  };
}
