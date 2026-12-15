import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { getNeonDb, isDatabaseUrlConfigured } from '@/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const dbConfigured = isDatabaseUrlConfigured(process.env.DATABASE_URL);
  const neonDb = getNeonDb();
  let dbConnected = false;
  let dbError: string | null = null;

  if (neonDb) {
    try {
      await neonDb.execute(sql`SELECT 1`);
      dbConnected = true;
    } catch (err: any) {
      dbError = err?.message || 'Database query failed';
    }
  } else {
    dbError = 'DATABASE_URL belum dikonfigurasi dengan benar.';
  }

  const midtransKey = process.env.MIDTRANS_SERVER_KEY || '';
  const midtransConfigured =
    Boolean(midtransKey) &&
    !midtransKey.includes('YOUR_') &&
    !midtransKey.includes('sample') &&
    !midtransKey.includes('dummy');

  const ok = dbConfigured && dbConnected;

  return NextResponse.json(
    {
      ok,
      database: {
        configured: dbConfigured,
        connected: dbConnected,
        error: dbError,
      },
      midtrans: {
        configured: midtransConfigured,
        mode: process.env.MIDTRANS_IS_PRODUCTION === 'true' ? 'production' : 'sandbox',
      },
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 }
  );
}
