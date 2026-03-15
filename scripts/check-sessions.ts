import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const sessions = await prisma.session.findMany();
  console.log('Sessions found:', sessions.length);

  for (const s of sessions) {
    console.log('\n---');
    console.log('  ID:', s.id);
    console.log('  Shop:', s.shop);
    console.log('  Token:', s.accessToken?.slice(0, 25) + '...');
    console.log('  Scope:', s.scope);
    console.log('  Online:', s.isOnline);
  }

  if (sessions.length === 0) {
    console.log('\nNo sessions found. The app needs to be installed on a store.');
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
