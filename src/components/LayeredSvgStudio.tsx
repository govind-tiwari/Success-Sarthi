import React, { useEffect, useId, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { ArrowDown, ArrowUp, Download, Eye, EyeOff, Layers, RefreshCw } from 'lucide-react';
import { SAMPLE_EDITABLE_SVG } from '../lib/seedData';
import { uploadAssetToR2 } from '../lib/storage/r2';
import { getFirebaseAuthHeaders } from '../lib/backend/providers/firebase/auth';

interface LayerInfo {
  id: string;
  label: string;
  visible: boolean;
  fill: string;
}

interface TextNodeInfo {
  index: number;
  value: string;
}

function parseSvgStructure(svgString: string): { layers: LayerInfo[]; texts: TextNodeInfo[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return { layers: [], texts: [] };

  const groups = Array.from(svgEl.children).filter((el) => el.tagName.toLowerCase() === 'g');
  const layers: LayerInfo[] = groups.map((g, idx) => {
    const id = g.getAttribute('id') || `layer-${idx + 1}`;
    const label = g.getAttribute('data-layer-name') || id;
    const style = g.getAttribute('display');
    const shape = g.querySelector('rect, circle, path, polygon, ellipse');
    const fill = shape?.getAttribute('fill') || '#0F2942';
    return {
      id,
      label,
      visible: style !== 'none',
      fill: /^#[0-9a-fA-F]{3,6}$/.test(fill) ? fill : '#0F2942',
    };
  });

  const texts: TextNodeInfo[] = Array.from(svgEl.querySelectorAll('text')).map((t, index) => ({
    index,
    value: t.textContent || '',
  }));

  return { layers, texts };
}

export const LayeredSvgStudio: React.FC<{ schoolId: string }> = ({ schoolId }) => {
  const idPrefix = useId();
  const [prompt, setPrompt] = useState(
    'Design a refined flat layered SVG school crest banner for Success Sarthi with navy blue (#0F2942) and antique gold (#C99A32) geometric layers, an open book, compass star, and clean typography.'
  );
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [rawSvg, setRawSvg] = useState(SAMPLE_EDITABLE_SVG);
  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [texts, setTexts] = useState<TextNodeInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const parsed = parseSvgStructure(rawSvg);
    setLayers(parsed.layers);
    setTexts(parsed.texts);
  }, [rawSvg]);

  const sanitizedSvg = useMemo(() => {
    return DOMPurify.sanitize(rawSvg, { USE_PROFILES: { svg: true } });
  }, [rawSvg]);

  const updateSvgDom = (mutator: (svgEl: SVGSVGElement) => void) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return;
    mutator(svgEl);
    setRawSvg(new XMLSerializer().serializeToString(svgEl));
  };

  const toggleLayerVisibility = (index: number) => {
    updateSvgDom((svgEl) => {
      const groups = Array.from(svgEl.children).filter((el) => el.tagName.toLowerCase() === 'g');
      const target = groups[index];
      if (!target) return;
      const hidden = target.getAttribute('display') === 'none';
      if (hidden) target.removeAttribute('display');
      else target.setAttribute('display', 'none');
    });
  };

  const moveLayer = (index: number, direction: -1 | 1) => {
    updateSvgDom((svgEl) => {
      const groups = Array.from(svgEl.children).filter((el) => el.tagName.toLowerCase() === 'g');
      const nextIdx = index + direction;
      if (nextIdx < 0 || nextIdx >= groups.length) return;
      const a = groups[index];
      const b = groups[nextIdx];
      if (direction === -1) svgEl.insertBefore(a, b);
      else svgEl.insertBefore(b, a);
    });
  };

  const recolorLayer = (index: number, color: string) => {
    updateSvgDom((svgEl) => {
      const groups = Array.from(svgEl.children).filter((el) => el.tagName.toLowerCase() === 'g');
      const target = groups[index];
      const firstShape = target?.querySelector('rect, circle, path, polygon, ellipse');
      if (firstShape) firstShape.setAttribute('fill', color);
    });
  };

  const updateTextCopy = (index: number, value: string) => {
    updateSvgDom((svgEl) => {
      const nodes = Array.from(svgEl.querySelectorAll('text'));
      if (nodes[index]) nodes[index].textContent = value;
    });
  };

  const handleGenerate = async () => {
    setLoading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const headers = await getFirebaseAuthHeaders();
      const res = await fetch('/api/studio/layered-svg', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, aspectRatio }),
      });
      const data = (await res.json().catch(() => ({}))) as { svg?: string; error?: string };
      if (!res.ok) {
        setErrorMessage(data.error || 'SVG generation failed.');
        return;
      }
      if (data.svg) setRawSvg(data.svg);
      setStatusMessage('Generated editable layered SVG with gemini-nano-banana-3.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to reach SVG generation endpoint.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportSvg = () => {
    const blob = new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `success-sarthi-asset-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToR2 = async () => {
    setErrorMessage(null);
    try {
      const file = new File([sanitizedSvg], `sarthi-layer-${Date.now()}.svg`, { type: 'image/svg+xml' });
      const result = await uploadAssetToR2(file, 'svg-studio', schoolId);
      setStatusMessage(
        result.mode === 'cloudflare-r2'
          ? `Uploaded SVG to Cloud Storage: ${result.key}`
          : `Prepared storage key (${result.key}). Add cloud storage credentials on the Cloud Backend to persist remotely.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
            Editable Brand & ID Card SVG Studio
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Generate layered vector graphics with <span className="font-mono text-xs">gemini-nano-banana-3</span>, toggle and reorder layers, edit text live, and export clean SVG files to Cloud Storage.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export .svg
          </button>
          <button
            type="button"
            onClick={handleSaveToR2}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
          >
            Save to R2
          </button>
        </div>
      </div>

      {/* Prompt bar */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row">
          <input
            id={`${idPrefix}-prompt`}
            aria-label="SVG generation prompt"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe a layered crest, event banner, or student ID card backdrop..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none"
          />
          <select
            id={`${idPrefix}-aspect-ratio`}
            aria-label="SVG aspect ratio"
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="16:9">16:9 Banner</option>
            <option value="1:1">1:1 Crest</option>
            <option value="4:3">4:3 Certificate</option>
            <option value="3:2">3:2 ID Card</option>
          </select>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[#0F2942] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Generating…' : 'Generate Layered SVG'}
          </button>
        </div>

        {errorMessage && (
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {errorMessage}
          </p>
        )}
        {statusMessage && (
          <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {statusMessage}
          </p>
        )}
      </div>

      {/* Live Preview + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6">
          <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <Layers className="h-3.5 w-3.5" />
              Live Sanitized Canvas
            </span>
            <button
              type="button"
              onClick={() => setRawSvg(SAMPLE_EDITABLE_SVG)}
              className="text-[#0F2942] hover:underline cursor-pointer"
            >
              Reset sample template
            </button>
          </div>
          <div
            className="flex min-h-[300px] items-center justify-center overflow-hidden rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 [&>svg]:max-h-[360px] [&>svg]:w-full [&>svg]:h-auto"
            dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
          />
        </div>

        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-[#0F2942]">Layers ({layers.length})</h3>
            <div className="mt-3 divide-y divide-slate-100">
              {layers.map((layer, idx) => (
                <div key={`${layer.id}-${idx}`} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="color"
                      aria-label={`Primary fill color for ${layer.label}`}
                      value={layer.fill}
                      onChange={(e) => recolorLayer(idx, e.target.value)}
                      title={`Change primary fill for ${layer.label}`}
                      className="h-6 w-6 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                    />
                    <span className="truncate text-xs font-medium text-slate-800">{layer.label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveLayer(idx, -1)}
                      disabled={idx === 0}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move layer backward"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveLayer(idx, 1)}
                      disabled={idx === layers.length - 1}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move layer forward"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleLayerVisibility(idx)}
                      className="rounded p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      aria-label="Toggle layer visibility"
                    >
                      {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-slate-400" />}
                    </button>
                  </div>
                </div>
              ))}
              {layers.length === 0 && (
                <p className="py-3 text-xs text-slate-500">No grouped &lt;g&gt; layers detected in this SVG.</p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-[#0F2942]">Editable Text Copy</h3>
            <div className="mt-3 space-y-2.5">
              {texts.map((t) => (
                <input
                  key={t.index}
                  aria-label={`Editable SVG text node ${t.index + 1}`}
                  type="text"
                  value={t.value}
                  onChange={(e) => updateTextCopy(t.index, e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-[#0F2942] focus:outline-none"
                />
              ))}
              {texts.length === 0 && (
                <p className="text-xs text-slate-500">No &lt;text&gt; nodes detected in this SVG.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
