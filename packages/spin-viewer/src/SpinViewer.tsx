import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { angleForFrame, frameFromPointerDelta, normalizeFrame } from "./spin";

export interface SpinViewerProps {
  readonly frame: number;
  readonly frameCount?: number;
  readonly frameUrls?: readonly string[];
  readonly variant?: "original" | "processed";
  readonly onFrameChange: (frame: number) => void;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly showControls?: boolean;
}

interface DragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startFrame: number;
  readonly width: number;
}

function drawWheel(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  perspective: number,
) {
  context.save();
  context.translate(x, y);
  context.scale(Math.max(0.42, perspective), 1);

  const tire = context.createRadialGradient(-radius * 0.28, -radius * 0.28, 2, 0, 0, radius);
  tire.addColorStop(0, "#61708a");
  tire.addColorStop(0.45, "#202838");
  tire.addColorStop(1, "#080b12");
  context.fillStyle = tire;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#aeb9ce";
  context.beginPath();
  context.arc(0, 0, radius * 0.46, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#1c2535";
  context.beginPath();
  context.arc(0, 0, radius * 0.17, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function drawSyntheticVehicle(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  angle: number,
  variant: "original" | "processed",
) {
  const centerX = width / 2;
  const floorY = height * 0.72;
  const side = Math.abs(Math.sin(angle));
  const facing = Math.cos(angle);
  const bodyWidth = Math.min(width * 0.72, Math.max(190, width * (0.3 + 0.18 * side)));
  const bodyHeight = Math.min(height * 0.23, Math.max(84, bodyWidth * 0.24));
  const perspective = 0.52 + side * 0.48;
  const sourceWobble = variant === "original" ? Math.sin(angle * 2) * 5 : 0;
  const x = centerX - bodyWidth / 2 + sourceWobble;
  const y = floorY - bodyHeight;

  const shadow = context.createRadialGradient(centerX, floorY + 8, 8, centerX, floorY + 8, bodyWidth * 0.58);
  shadow.addColorStop(0, "rgba(2, 5, 12, .68)");
  shadow.addColorStop(1, "rgba(2, 5, 12, 0)");
  context.fillStyle = shadow;
  context.beginPath();
  context.ellipse(centerX, floorY + 8, bodyWidth * 0.58, bodyHeight * 0.32, 0, 0, Math.PI * 2);
  context.fill();

  const wheelRadius = Math.max(18, bodyHeight * 0.34);
  drawWheel(context, x + bodyWidth * 0.22, floorY - 5, wheelRadius, perspective);
  drawWheel(context, x + bodyWidth * 0.78, floorY - 5, wheelRadius, perspective);

  const body = context.createLinearGradient(x, y, x + bodyWidth, floorY);
  body.addColorStop(0, variant === "processed" ? "#9fb9ff" : "#7288b8");
  body.addColorStop(0.38, variant === "processed" ? "#486ee7" : "#3c568f");
  body.addColorStop(0.72, variant === "processed" ? "#1d3b9b" : "#23366d");
  body.addColorStop(1, "#111d43");

  context.fillStyle = body;
  context.beginPath();
  context.roundRect(x, y + bodyHeight * 0.32, bodyWidth, bodyHeight * 0.68, [20, 30, 14, 14]);
  context.fill();

  const cabinWidth = bodyWidth * (0.48 + side * 0.1);
  const cabinX = centerX - cabinWidth / 2 + sourceWobble;
  context.fillStyle = body;
  context.beginPath();
  context.moveTo(cabinX, y + bodyHeight * 0.4);
  context.lineTo(cabinX + cabinWidth * 0.17, y);
  context.lineTo(cabinX + cabinWidth * 0.79, y);
  context.lineTo(cabinX + cabinWidth, y + bodyHeight * 0.42);
  context.closePath();
  context.fill();

  const glass = context.createLinearGradient(cabinX, y, cabinX + cabinWidth, y + bodyHeight * 0.45);
  glass.addColorStop(0, "rgba(197, 226, 255, .8)");
  glass.addColorStop(0.45, "rgba(65, 93, 140, .9)");
  glass.addColorStop(1, "rgba(12, 25, 52, .94)");
  context.fillStyle = glass;
  context.beginPath();
  context.moveTo(cabinX + cabinWidth * 0.08, y + bodyHeight * 0.34);
  context.lineTo(cabinX + cabinWidth * 0.22, y + bodyHeight * 0.08);
  context.lineTo(cabinX + cabinWidth * 0.76, y + bodyHeight * 0.08);
  context.lineTo(cabinX + cabinWidth * 0.91, y + bodyHeight * 0.34);
  context.closePath();
  context.fill();

  context.strokeStyle = "rgba(224, 237, 255, .5)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(cabinX + cabinWidth * 0.51, y + bodyHeight * 0.08);
  context.lineTo(cabinX + cabinWidth * 0.51, y + bodyHeight * 0.36);
  context.stroke();

  const lightX = facing >= 0 ? x + bodyWidth - 12 : x + 12;
  context.fillStyle = facing >= 0 ? "#dffcff" : "#ff6a72";
  context.shadowColor = context.fillStyle as string;
  context.shadowBlur = variant === "processed" ? 18 : 8;
  context.beginPath();
  context.roundRect(lightX - 7, y + bodyHeight * 0.48, 14, bodyHeight * 0.18, 6);
  context.fill();
  context.shadowBlur = 0;

  context.strokeStyle = "rgba(225, 235, 255, .48)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x + bodyWidth * 0.12, y + bodyHeight * 0.43);
  context.lineTo(x + bodyWidth * 0.88, y + bodyHeight * 0.43);
  context.stroke();
}

export function SpinViewer({
  frame,
  frameCount: requestedFrameCount = 64,
  frameUrls,
  variant = "processed",
  onFrameChange,
  ariaLabel = "Interactive 360 degree vehicle spin",
  className = "",
  showControls = true,
}: SpinViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const frameCount = frameUrls?.length || requestedFrameCount;
  const normalizedFrame = normalizeFrame(frame, frameCount);

  const draw = useCallback(() => {
    if (frameUrls?.length) return;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const bounds = stage.getBoundingClientRect();
    const width = Math.max(320, bounds.width || 720);
    const height = Math.max(260, bounds.height || 430);
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);

    const backdrop = context.createLinearGradient(0, 0, width, height);
    backdrop.addColorStop(0, variant === "processed" ? "#101a31" : "#171c2a");
    backdrop.addColorStop(0.55, variant === "processed" ? "#09101e" : "#101521");
    backdrop.addColorStop(1, "#050812");
    context.fillStyle = backdrop;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = variant === "processed" ? "rgba(105, 239, 213, .08)" : "rgba(157, 172, 202, .05)";
    context.lineWidth = 1;
    const horizon = height * 0.73;
    for (let offset = -width; offset <= width * 2; offset += 54) {
      context.beginPath();
      context.moveTo(width / 2, horizon - 2);
      context.lineTo(offset, height);
      context.stroke();
    }
    for (let y = horizon; y < height; y += Math.max(14, (y - horizon) * 0.3)) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }

    drawSyntheticVehicle(context, width, height, angleForFrame(normalizedFrame, frameCount), variant);
  }, [frameCount, frameUrls, normalizedFrame, variant]);

  useEffect(() => {
    draw();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(draw);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [draw]);

  useEffect(() => {
    if (!frameUrls?.length || typeof Image === "undefined") return;
    const offsets = [-2, -1, 1, 2];
    const images = offsets.map((offset) => {
      const image = new Image();
      image.src = frameUrls[normalizeFrame(normalizedFrame + offset, frameCount)] ?? "";
      return image;
    });
    return () => images.forEach((image) => { image.src = ""; });
  }, [frameCount, frameUrls, normalizedFrame]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.setPointerCapture(event.pointerId);
    const bounds = stage.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startFrame: normalizedFrame,
      width: bounds.width,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    onFrameChange(frameFromPointerDelta(drag.startFrame, event.clientX - drag.startX, drag.width, frameCount));
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      stageRef.current?.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let nextFrame = normalizedFrame;
    if (event.key === "ArrowLeft") nextFrame -= 1;
    else if (event.key === "ArrowRight") nextFrame += 1;
    else if (event.key === "Home") nextFrame = 0;
    else if (event.key === "End") nextFrame = frameCount - 1;
    else return;

    event.preventDefault();
    onFrameChange(normalizeFrame(nextFrame, frameCount));
  };

  return (
    <section className={`spin-viewer ${className}`.trim()} data-variant={variant}>
      <div
        ref={stageRef}
        className="spin-viewer__stage"
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={1}
        aria-valuemax={frameCount}
        aria-valuenow={normalizedFrame + 1}
        aria-valuetext={`Frame ${normalizedFrame + 1} of ${frameCount}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        {frameUrls?.length
          ? <img className="spin-viewer__frame" src={frameUrls[normalizedFrame]} alt="" draggable={false} />
          : <canvas ref={canvasRef} aria-hidden="true" />}
        <div className="spin-viewer__topline" aria-hidden="true">
          <span>{frameUrls?.length ? "Vehicle walkaround" : variant === "processed" ? "Centered derivative" : "Source frames"}</span>
          <span>{frameCount} frames</span>
        </div>
        <div className="spin-viewer__hint" aria-hidden="true">
          <span className="spin-viewer__drag-icon">↔</span>
          Drag to rotate
        </div>
      </div>
      {showControls && <div className="spin-viewer__controls">
        <button
          type="button"
          className="spin-viewer__step"
          aria-label="Previous vehicle frame"
          onClick={() => onFrameChange(normalizeFrame(normalizedFrame - 1, frameCount))}
        >
          ←
        </button>
        <label className="spin-viewer__scrubber">
          <span className="sr-only">Vehicle rotation frame</span>
          <input
            type="range"
            min={0}
            max={frameCount - 1}
            value={normalizedFrame}
            onChange={(event) => onFrameChange(Number(event.currentTarget.value))}
          />
          <span aria-hidden="true">{String(normalizedFrame + 1).padStart(2, "0")} / {frameCount}</span>
        </label>
        <button
          type="button"
          className="spin-viewer__step"
          aria-label="Next vehicle frame"
          onClick={() => onFrameChange(normalizeFrame(normalizedFrame + 1, frameCount))}
        >
          →
        </button>
      </div>}
    </section>
  );
}
