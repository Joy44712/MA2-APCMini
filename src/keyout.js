// Sends the notes that press grandMA2's console keys. They go out on a virtual MIDI
// port (loopMIDI) that onPC has as its MIDI In Device: Windows lets only one program
// listen to the APC itself, and that is us.
import midi from "@julusian/midi";

const CHANNEL = 16; // kept away from channel 1, where the operator's own MIDI remotes usually are
export const KEY_CHANNEL = String(CHANNEL);
const NOT_VIRTUAL = /^(APC mini|MIDIOUT\d+ \(APC mini|Microsoft GS)/;

/** onLog(text) is told which port is used, or that there is none. */
export function createKeyOut({ onLog }) {
  const output = new midi.Output();
  let wanted = ""; // port name to use; "" takes the first one there is
  let open = null; // name of the port in use
  let complained = false;

  /** Names of the ports a console key could go out on, in the order Windows lists them. */
  function ports() {
    const names = [];
    for (let i = 0; i < output.getPortCount(); i++) names.push(output.getPortName(i));
    return names.filter((name) => !NOT_VIRTUAL.test(name));
  }

  function connect() {
    if (open) return true;
    for (let i = 0; i < output.getPortCount(); i++) {
      const name = output.getPortName(i);
      if (NOT_VIRTUAL.test(name) || (wanted && name !== wanted)) continue;
      output.openPort(i);
      open = name;
      complained = false;
      onLog(`控台實體鍵從 MIDI 埠「${name}」送出`);
      return true;
    }
    if (!complained) onLog(wanted ? `找不到 MIDI 埠「${wanted}」，控台實體鍵送不出去` : "找不到可以送出控台實體鍵的虛擬 MIDI 埠（需要 loopMIDI）");
    complained = true;
    return false;
  }

  return {
    ports,

    /** Send on the port called `name` from now on; "" means the first one there is. */
    use(name) {
      if (name === wanted) return;
      wanted = name;
      if (open) output.closePort();
      open = null;
      complained = false;
    },

    /** Press (`down`) or release the console key mapped to `note`. */
    send(note, down) {
      if (connect()) output.sendMessage([(down ? 0x90 : 0x80) + CHANNEL - 1, note, down ? 127 : 0]);
    },
    close() {
      if (open) output.closePort();
    },
  };
}
