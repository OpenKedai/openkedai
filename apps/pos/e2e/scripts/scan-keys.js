// A Maestro script (GraalJS, run by Maestro on the machine, not on the device): asks
// keys-server.mjs to type CODE into the emulator as a keyboard scanner, by METHOD (keyevent,
// the default, or text). Fails the step if the server couldn't.
const method = typeof METHOD === "undefined" ? "keyevent" : METHOD;
const response = http.post(`http://127.0.0.1:8097/scan?method=${method}`, { body: CODE });
if (!response.ok) throw new Error(`keys server: ${response.status} ${response.body}`);
output.scan = json(response.body);
