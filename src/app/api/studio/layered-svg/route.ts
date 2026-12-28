import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getServerSupabaseForUat, requireAdmin } from '@/lib/server/auth';

function getImageBetaAi() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 300_000,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function sanitizeSvgOutput(rawSvg: string): string {
  return rawSvg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<foreignObject\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(\b(?:xlink:)?href\s*=\s*["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^"']*(["'])/gi, '$1#$2')
    .replace(/(\b(?:src)\s*=\s*["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^"']*(["'])/gi, '$1#$2');
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const { prompt, aspectRatio = '1:1', schoolId: rawSchoolId } = body ?? {};
    const schoolId = String(rawSchoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi')
      .trim()
      .slice(0, 64);

    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return errorResponse!;

    const authCheck = await requireAdmin(supabase, req, schoolId);
    if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

    if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.trim().length > 800) {
      return NextResponse.json({ error: 'Please enter a prompt between 5 and 800 characters.' }, { status: 400 });
    }

    const imageBetaAi = getImageBetaAi();
    if (!imageBetaAi) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured. Add a server-side secret to generate layered SVGs.' },
        { status: 503 }
      );
    }

    const allowedRatios = new Set(['1:1', '4:3', '16:9', '3:4', '3:2']);
    const safeRatio = allowedRatios.has(String(aspectRatio)) ? String(aspectRatio) : '1:1';

    const interaction = await imageBetaAi.interactions.create({
      model: 'gemini-nano-banana-3',
      input: prompt.trim(),
      generation_config: {
        image_config: { task: 'svg_layering' },
        thinking_level: 'medium',
      },
      response_format: {
        type: 'image',
        aspect_ratio: safeRatio,
      },
      store: false,
    });

    let svgContent = '';
    let previewDataUrl = '';
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'image' && block.data) {
            if (block.mime_type === 'image/svg+xml') {
              svgContent = Buffer.from(block.data, 'base64').toString('utf-8');
            } else {
              previewDataUrl = `data:${block.mime_type || 'image/png'};base64,${block.data}`;
            }
          }
        }
      }
    }

    if (!svgContent) {
      return NextResponse.json({ error: 'The model did not return an image/svg+xml block.' }, { status: 502 });
    }
    const sanitizedSvg = sanitizeSvgOutput(svgContent);
    return NextResponse.json({ svg: sanitizedSvg, previewDataUrl, model: 'gemini-nano-banana-3' });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
      return NextResponse.json({ error: 'SVG generation rate limit reached. Please try again later.' }, { status: 429 });
    }
    if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
      return NextResponse.json({ error: 'SVG generation service is misconfigured on the server.' }, { status: 503 });
    }
    return NextResponse.json({ error: 'SVG generation failed.' }, { status: 500 });
  }
}
