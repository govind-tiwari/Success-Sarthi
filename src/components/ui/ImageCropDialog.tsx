'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Cropper, { type Area, type MediaSize, type Point } from 'react-easy-crop';
import { Check, RotateCcw, RotateCw, X } from 'lucide-react';
import { SchoolLogoLoader } from './SchoolLogoLoader';
import { decodeImageOnce, releaseDecodedImage, type RetainedImageDecode } from '@/lib/storage/decodeImage';

export type CropPreset = 'logo' | 'banner' | 'portrait' | 'gallery' | 'free';

export interface ImageCropDialogProps {
  file: File | null;
  open: boolean;
  preset?: CropPreset;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
  onUseOriginal?: () => void;
}

interface PresetOption {
  id: CropPreset;
  label: string;
  aspect?: number;
  maxWidth: number;
  maxHeight: number;
}

const PRESET_OPTIONS: PresetOption[] = [
  { id: 'free', label: 'Free', maxWidth: 1920, maxHeight: 1920 },
  { id: 'logo', label: '1:1 (Logo)', aspect: 1, maxWidth: 512, maxHeight: 512 },
  { id: 'portrait', label: '3:4 (Portrait)', aspect: 3 / 4, maxWidth: 720, maxHeight: 960 },
  { id: 'banner', label: '16:9 (Banner)', aspect: 16 / 9, maxWidth: 1920, maxHeight: 1080 },
  { id: 'gallery', label: '4:3 (Gallery)', aspect: 4 / 3, maxWidth: 1600, maxHeight: 1200 },
];

const PRESET_MAP: Record<CropPreset, PresetOption> = PRESET_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<CropPreset, PresetOption>
);

function computeOutputDimensions(
  cropArea: Area | null,
  preset: CropPreset
): { width: number; height: number } | null {
  if (!cropArea || cropArea.width <= 0 || cropArea.height <= 0) {
    return null;
  }
  const limits = PRESET_MAP[preset];
  const scale = Math.min(1, limits.maxWidth / cropArea.width, limits.maxHeight / cropArea.height);
  return {
    width: Math.max(1, Math.round(cropArea.width * scale)),
    height: Math.max(1, Math.round(cropArea.height * scale)),
  };
}

function replaceExtension(filename: string, nextExt: string): string {
  const base = filename.replace(/\.[^.]+$/, '') || 'cropped-image';
  return `${base}.${nextExt}`;
}

async function renderCroppedFile(
  decoded: RetainedImageDecode,
  sourceFile: File,
  croppedAreaPixels: Area,
  rotationDeg: number,
  preset: CropPreset
): Promise<File> {
  const image = decoded.image;
  const rotRad = (rotationDeg * Math.PI) / 180;

  const sin = Math.abs(Math.sin(rotRad));
  const cos = Math.abs(Math.cos(rotRad));
  const rawBBoxWidth = Math.max(1, Math.round(image.width * cos + image.height * sin));
  const rawBBoxHeight = Math.max(1, Math.round(image.width * sin + image.height * cos));

  // Cap working canvas dimension to avoid mobile browser OOM crashes on high-MP photos (e.g. 50MP camera shots)
  const MAX_WORKING_DIM = 2048;
  const workScale = Math.min(1, MAX_WORKING_DIM / Math.max(rawBBoxWidth, rawBBoxHeight));
  const bBoxWidth = Math.max(1, Math.round(rawBBoxWidth * workScale));
  const bBoxHeight = Math.max(1, Math.round(rawBBoxHeight * workScale));

  const rotatedCanvas = document.createElement('canvas');
  rotatedCanvas.width = bBoxWidth;
  rotatedCanvas.height = bBoxHeight;
  const rotCtx = rotatedCanvas.getContext('2d');
  if (!rotCtx) {
    throw new Error('Unable to initialize image canvas.');
  }

  rotCtx.imageSmoothingEnabled = true;
  rotCtx.imageSmoothingQuality = 'high';
  rotCtx.translate(bBoxWidth / 2, bBoxHeight / 2);
  rotCtx.rotate(rotRad);
  rotCtx.scale(workScale, workScale);
  rotCtx.translate(-image.width / 2, -image.height / 2);
  rotCtx.drawImage(image, 0, 0);

  const safeCropX = Math.max(0, Math.round(croppedAreaPixels.x * workScale));
  const safeCropY = Math.max(0, Math.round(croppedAreaPixels.y * workScale));
  const safeCropW = Math.max(1, Math.min(bBoxWidth - safeCropX, Math.round(croppedAreaPixels.width * workScale)));
  const safeCropH = Math.max(1, Math.min(bBoxHeight - safeCropY, Math.round(croppedAreaPixels.height * workScale)));

  const outputSize = computeOutputDimensions(
    {
      x: Math.max(0, Math.round(croppedAreaPixels.x)),
      y: Math.max(0, Math.round(croppedAreaPixels.y)),
      width: Math.max(1, Math.round(croppedAreaPixels.width)),
      height: Math.max(1, Math.round(croppedAreaPixels.height)),
    },
    preset
  ) ?? { width: safeCropW, height: safeCropH };

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outputSize.width;
  outCanvas.height = outputSize.height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    rotatedCanvas.width = 0;
    rotatedCanvas.height = 0;
    throw new Error('Unable to initialize output canvas.');
  }

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    rotatedCanvas,
    safeCropX,
    safeCropY,
    safeCropW,
    safeCropH,
    0,
    0,
    outputSize.width,
    outputSize.height
  );

  // Release intermediate working canvas immediately
  rotatedCanvas.width = 0;
  rotatedCanvas.height = 0;

  // Preserve transparency for PNG/WebP/SVG sources with WebP, and use JPEG for JPEG sources
  const preferredMime = sourceFile.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const quality = preset === 'portrait' || preset === 'logo' ? 0.78 : 0.8;

  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          outCanvas.toBlob(
            (fallback) => {
              if (fallback) resolve(fallback);
              else reject(new Error('Failed to export cropped image.'));
            },
            'image/jpeg',
            quality
          );
        }
      },
      preferredMime,
      quality
    );
  });

  // Release output canvas buffer
  outCanvas.width = 0;
  outCanvas.height = 0;

  const finalMime = blob.type || preferredMime;
  const ext = finalMime === 'image/jpeg' ? 'jpg' : finalMime === 'image/png' ? 'png' : 'webp';
  return new File([blob], replaceExtension(sourceFile.name, ext), {
    type: finalMime,
    lastModified: Date.now(),
  });
}

export const ImageCropDialog: React.FC<ImageCropDialogProps> = ({
  file,
  open,
  preset = 'free',
  onCancel,
  onConfirm,
  onUseOriginal,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<CropPreset>(preset);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [baseRotation, setBaseRotation] = useState<number>(0);
  const [fineRotation, setFineRotation] = useState<number>(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const totalRotation = baseRotation + fineRotation;

  // Reset controls whenever a new file/preset opens
  useEffect(() => {
    if (!open || !file) return;
    setSelectedPreset(preset);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setBaseRotation(0);
    setFineRotation(0);
    setCroppedAreaPixels(null);
    setNaturalSize(null);
    setErrorMsg(null);
    setMediaError(null);
    setIsApplying(false);
  }, [open, file, preset]);

  // Single retained decode: validation already decoded this exact File for
  // dimensions, so reuse that decode for preview + render instead of
  // decoding again here and again in renderCroppedFile. A decode failure
  // is a media error: Apply and Use Original stay disabled because the
  // original itself is unreadable/corrupt in this browser.
  const decodedRef = useRef<RetainedImageDecode | null>(null);
  useEffect(() => {
    if (!open || !file) {
      setImageUrl(null);
      decodedRef.current = null;
      return;
    }
    let active = true;
    decodeImageOnce(file)
      .then((decoded) => {
        if (!active) return;
        decodedRef.current = decoded;
        setNaturalSize({ width: decoded.width, height: decoded.height });
        setMediaError(null);
        setImageUrl(decoded.objectUrl);
      })
      .catch(() => {
        if (!active) return;
        decodedRef.current = null;
        setImageUrl(null);
        setCroppedAreaPixels(null);
        setMediaError(
          'This image could not be decoded in this browser. It may be corrupted or in an unsupported format. Choose a JPG, PNG or WebP image instead.'
        );
      });
    return () => {
      active = false;
      decodedRef.current = null;
      releaseDecodedImage(file);
    };
  }, [open, file]);

  // Sync native <dialog> modal state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && file) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, file]);

  const activeAspect = useMemo(() => {
    const config = PRESET_MAP[selectedPreset];
    if (config.aspect) return config.aspect;
    if (naturalSize && naturalSize.height > 0) {
      return naturalSize.width / naturalSize.height;
    }
    return 4 / 3;
  }, [selectedPreset, naturalSize]);

  const outputDimensions = useMemo(
    () => computeOutputDimensions(croppedAreaPixels, selectedPreset),
    [croppedAreaPixels, selectedPreset]
  );

  const handleReset = useCallback(() => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setBaseRotation(0);
    setFineRotation(0);
    setSelectedPreset(preset);
    setCroppedAreaPixels(null);
    setErrorMsg(null);
  }, [preset]);

  // Any control change invalidates the previously reported crop area.
  // Clearing it disables Apply until react-easy-crop reports the area for
  // the new ratio/zoom/rotation/crop, so a stale area can never be
  // rendered against new transform settings.
  const handlePresetChange = useCallback((next: CropPreset) => {
    setCroppedAreaPixels(null);
    setSelectedPreset(next);
  }, []);
  const handleZoomChange = useCallback((next: number) => {
    setCroppedAreaPixels(null);
    setZoom(next);
  }, []);
  const handleCropChange = useCallback((next: Point) => {
    setCroppedAreaPixels(null);
    setCrop(next);
  }, []);
  const handleBaseRotationChange = useCallback((delta: number) => {
    setCroppedAreaPixels(null);
    setBaseRotation((r) => r + delta);
  }, []);
  const handleFineRotationChange = useCallback((next: number) => {
    setCroppedAreaPixels(null);
    setFineRotation(next);
  }, []);

  const handleCropComplete = useCallback((_croppedArea: Area, pixels: Area) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const handleMediaLoaded = useCallback((mediaSize: MediaSize) => {
    setNaturalSize({ width: mediaSize.naturalWidth, height: mediaSize.naturalHeight });
  }, []);

  const handleConfirm = async () => {
    if (!file || !imageUrl || !croppedAreaPixels || isApplying || mediaError) return;
    const decoded = decodedRef.current;
    if (!decoded) {
      setMediaError('This image could not be decoded in this browser. Choose a JPG, PNG or WebP image instead.');
      return;
    }
    setIsApplying(true);
    setErrorMsg(null);
    try {
      const croppedFile = await renderCroppedFile(
        decoded,
        file,
        croppedAreaPixels,
        totalRotation,
        selectedPreset
      );
      onConfirm(croppedFile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? `Could not crop this image: ${err.message}` : 'Could not crop this image. Try another ratio or use the original.');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!isApplying) onCancel();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !isApplying) {
          onCancel();
        }
      }}
      className="m-auto w-[min(96vw,44rem)] max-h-[94dvh] overflow-hidden rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex max-h-[94dvh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 id={titleId} className="font-display text-lg font-semibold text-[#0F2942]">
              Crop &amp; Adjust Image
            </h2>
            {file && (
              <p className="truncate text-xs text-slate-500 max-w-[260px] sm:max-w-md">{file.name}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {outputDimensions && (
              <span
                aria-label="Output dimensions"
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-medium text-slate-700 tabular-nums"
              >
                {outputDimensions.width} × {outputDimensions.height} px
              </span>
            )}
            <button
              type="button"
              onClick={onCancel}
              disabled={isApplying}
              aria-label="Close image crop dialog"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Crop Canvas */}
        <div className="relative h-[min(45dvh,20rem)] min-h-56 w-full bg-slate-950">
          {imageUrl && (
            <Cropper
              image={imageUrl}
              crop={crop}
              zoom={zoom}
              rotation={totalRotation}
              aspect={activeAspect}
              minZoom={1}
              maxZoom={3}
              onCropChange={handleCropChange}
              onZoomChange={handleZoomChange}
              onCropAreaChange={handleCropComplete}
              onCropComplete={handleCropComplete}
              onMediaLoaded={handleMediaLoaded}
            />
          )}
        </div>

        {/* Controls */}
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Aspect Ratio Pills */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Aspect Ratio
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Aspect ratio presets">
              {PRESET_OPTIONS.map((option) => {
                const isSelected = selectedPreset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handlePresetChange(option.id)}
                    className={`min-h-[44px] rounded-full border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#0F2942] bg-[#0F2942] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zoom & Rotation Sliders */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Zoom</span>
                <span className="font-mono text-slate-500 tabular-nums">{zoom.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(e) => handleZoomChange(Number(e.target.value))}
                aria-label="Zoom level"
                className="w-full accent-[#0F2942]"
              />
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Rotate</span>
                <span className="font-mono text-slate-500 tabular-nums">{totalRotation}°</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBaseRotationChange(-90)}
                  aria-label="Rotate 90 degrees counter-clockwise"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  -90°
                </button>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={fineRotation}
                  onChange={(e) => handleFineRotationChange(Number(e.target.value))}
                  aria-label="Fine rotation angle"
                  className="min-w-0 flex-1 accent-[#0F2942]"
                />
                <button
                  type="button"
                  onClick={() => handleBaseRotationChange(90)}
                  aria-label="Rotate 90 degrees clockwise"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  +90°
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {mediaError && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              <p>{mediaError}</p>
              <p className="mt-1 font-normal">
                The original cannot be used safely either, because it does not decode. Cancel and choose another image.
              </p>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              <p>{errorMsg}</p>
              <p className="mt-1 font-normal">
                Try another ratio, reset the crop, or use the original image if it already meets the 5 MB limit.
              </p>
              {onUseOriginal && !mediaError && (
                <button
                  type="button"
                  onClick={onUseOriginal}
                  className="mt-2 min-h-[44px] rounded-md border border-rose-300 bg-white px-3 py-2 font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  Use original image
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
          <button
            type="button"
            onClick={handleReset}
            disabled={isApplying}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={isApplying}
              className="rounded-md border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            {onUseOriginal && !mediaError && (
              <button
                type="button"
                onClick={onUseOriginal}
                disabled={isApplying}
                className="rounded-md border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Use Original
              </button>
            )}
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isApplying || !croppedAreaPixels || Boolean(mediaError)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              {isApplying ? (
                <SchoolLogoLoader size="xs" inline label="Processing…" className="text-white" />
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply Crop
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
