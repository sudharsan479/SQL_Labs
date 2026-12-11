function cleanEnv(val: string | undefined): string {
  return (val ?? '').trim().replace(/^["']|["']$/g, '');
}

export async function GET(): Promise<Response> {
  // Only expose intentionally public client-side Supabase keys (never service_role or GEMINI_API_KEY)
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

  return Response.json({
    supabaseUrl: supabaseUrl.startsWith('http') ? supabaseUrl : '',
    supabaseAnonKey: supabaseAnonKey.length > 10 ? supabaseAnonKey : '',
    aiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
  });
}
