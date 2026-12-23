import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

interface Props {
  label: string;
  /** Turns what was scanned or pasted into a value, or null if it isn't the right kind of code. */
  read: (text: string) => string | null;
  value: string;
  onChange: (text: string) => void;
}

/** A box for a code from a customer's phone: scan it with the camera, or paste it. */
export function CodeInput({ label, read, value, onChange }: Props) {
  const [scanning, setScanning] = useState(false);
  const wrong = value !== "" && read(value) === null;
  return (
    <div className="code-input">
      <label>
        {label}
        <input value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} autoComplete="off" aria-invalid={wrong} />
      </label>
      <button type="button" className="quiet" onClick={() => setScanning(!scanning)}>
        {scanning ? "Stop camera" : "Scan with camera"}
      </button>
      {wrong && <p className="error">That isn't the right kind of code.</p>}
      {scanning && (
        <Scanner
          onCode={(text) => {
            if (read(text) === null) return;
            onChange(text);
            setScanning(false);
          }}
        />
      )}
    </div>
  );
}

function Scanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const handler = useRef(onCode);
  handler.current = onCode;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const canvas = document.createElement("canvas");

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      } catch {
        setProblem("The camera isn't available. Paste the code instead.");
        return;
      }
      if (stopped || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      await video.current.play();
      timer = setInterval(look, 200);
    }

    function look() {
      const view = video.current;
      const pen = canvas.getContext("2d", { willReadFrequently: true });
      if (!view?.videoWidth || !pen) return;
      canvas.width = view.videoWidth;
      canvas.height = view.videoHeight;
      pen.drawImage(view, 0, 0);
      const picture = pen.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(picture.data, picture.width, picture.height);
      if (found) handler.current(found.data);
    }

    void start();
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (problem) return <p className="error">{problem}</p>;
  return <video ref={video} className="scanner" muted playsInline aria-label="Camera view" />;
}
