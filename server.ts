import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function cleanEnv(val: string | undefined): string {
  return (val ?? '').trim().replace(/^["']|["']$/g, '');
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = cleanEnv(
    process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.VITE_GEMINI_API_KEY,
  );
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/config', (_req, res) => {
    const supabaseUrl = cleanEnv(
      process.env.VITE_SUPABASE_URL ||
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL,
    );
    const supabaseAnonKey = cleanEnv(
      process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
    );
    const geminiKey = cleanEnv(
      process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY ||
        process.env.VITE_GEMINI_API_KEY,
    );

    res.json({
      supabaseUrl: supabaseUrl.startsWith('http') ? supabaseUrl : '',
      supabaseAnonKey: supabaseAnonKey.length > 10 ? supabaseAnonKey : '',
      aiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/ai/debug-sql', async (req, res) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Add it in environment variables and redeploy.',
      });
      return;
    }

    const body = req.body as {
      sql?: string;
      errorMessage?: string;
      schemaSummary?: string;
    };

    const sql = typeof body.sql === 'string' ? body.sql.slice(0, 12000) : '';
    const errorMessage = typeof body.errorMessage === 'string' ? body.errorMessage.slice(0, 2000) : '';
    const schemaSummary =
      typeof body.schemaSummary === 'string' ? body.schemaSummary.slice(0, 8000) : '';

    if (!sql.trim()) {
      res.status(400).json({ error: 'SQL text is required.' });
      return;
    }

    try {
      const prompt = [
        'Analyze this SQLite 3 query and find the bug.',
        errorMessage ? `SQLite Error: ${errorMessage}` : 'No runtime error provided; inspect for logical or syntax bugs.',
        schemaSummary ? `Current Database Schema:\n${schemaSummary}` : 'No tables currently exist in the database.',
        `SQL Query:\n${sql}`,
      ].join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a concise SQLite 3 bug finder inside a SQL IDE. Return a brief, accurate explanation (1-2 sentences), the exact bugLocation (e.g. Line 2, near "FROM"), and a corrected SQLite query in fixedSql. Do not invent tables or columns that are not in the schema or created inside the script itself.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              explanation: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence explanation of the bug in plain language.',
              },
              bugLocation: {
                type: Type.STRING,
                description: 'Short pointer to where the issue is in the SQL query.',
              },
              fixedSql: {
                type: Type.STRING,
                description: 'Corrected SQLite 3 query preserving user intent.',
              },
            },
            required: ['explanation', 'bugLocation', 'fixedSql'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        explanation?: string;
        bugLocation?: string;
        fixedSql?: string;
      };

      res.json({
        explanation: parsed.explanation ?? 'Could not identify a specific bug.',
        bugLocation: parsed.bugLocation ?? 'Query',
        fixedSql: parsed.fixedSql ?? sql,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Bug Finder request failed.';
      res.status(500).json({ error: msg });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QueryLab server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QueryLab server:', err);
  process.exit(1);
});
