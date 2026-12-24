/** Whether this browser can draw the 3D scene at all. Asked once: making a context is not free. */
let answer: boolean | undefined;

export function can3D(): boolean {
  if (answer === undefined) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      answer = gl !== null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      answer = false;
    }
  }
  return answer;
}
