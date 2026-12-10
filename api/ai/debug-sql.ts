import { GoogleGenAI, Type } from '@google/genai';

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return Response.json(
      { error: 'GEMINI_API_KEY is not configured in project environment variables.' },
      { status: 503 },
    );
  }

  let body: { sql?: string; errorMessage?: string; schemaSummary?: string };
  try {
    body = (await request.json()) as {
      sql?: string;
      errorMessage?: string;
      schemaSummary?: string;
    };
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const sql = typeof body.sql === 'string' ? body.sql.slice(0, 12000) : '';
  const errorMessage = typeof body.errorMessage === 'string' ? body.errorMessage.slice(0, 2000) : '';
  const schemaSummary =
    typeof body.schemaSummary === 'string' ? body.schemaSummary.slice(0, 8000) : '';

  if (!sql.trim()) {
    return Response.json({ error: 'SQL text is required.' }, { status: 400 });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = [
      'Analyze this SQL query and find the bug.',
      errorMessage ? `Error: ${errorMessage}` : 'Inspect for syntax or schema bugs.',
      schemaSummary ? `Current Database Schema:\n${schemaSummary}` : 'No tables currently exist.',
      `SQL Query:\n${sql}`,
    ].join('\n\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are a concise SQL bug finder inside a SQL IDE. Return a brief explanation (1-2 sentences), bugLocation, and corrected SQL in fixedSql compatible with the current SQLite engine.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            explanation: { type: Type.STRING },
            bugLocation: { type: Type.STRING },
            fixedSql: { type: Type.STRING },
          },
          required: ['explanation', 'bugLocation', 'fixedSql'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      explanation?: string;
      bugLocation?: string;
      fixedSql?: string;
    };

    return Response.json({
      explanation: parsed.explanation ?? 'Could not identify a specific bug.',
      bugLocation: parsed.bugLocation ?? 'Query',
      fixedSql: parsed.fixedSql ?? sql,
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'AI Bug Finder request failed.' },
      { status: 500 },
    );
  }
}
