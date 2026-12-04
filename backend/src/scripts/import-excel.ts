import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import { ImportService } from '../modules/import/import.service';
import { prisma } from '../utils/prisma';

async function main() {
  const dataDir = process.argv[2] || path.resolve(process.cwd(), 'data');
  const rfidFile = path.join(dataDir, 'HCMUE - RFID.xlsx');
  const volFile = path.join(dataDir, 'Thông tin tình nguyện.xlsx');

  if (fs.existsSync(rfidFile)) {
    console.log(`[Import] Importing ${rfidFile}...`);
    const rfidSummary = await ImportService.importRfidExcel(rfidFile, { fileName: 'HCMUE - RFID.xlsx' });
    console.log('[Import] RFID Summary:', JSON.stringify({ ...rfidSummary, conflicts: rfidSummary.conflicts.length, errors: rfidSummary.errors.length }));
  } else {
    console.log(`[Import] File not found: ${rfidFile}`);
  }

  if (fs.existsSync(volFile)) {
    console.log(`[Import] Importing ${volFile}...`);
    const volSummary = await ImportService.importVolunteerExcel(volFile, { fileName: 'Thông tin tình nguyện.xlsx' });
    console.log('[Import] Volunteer Summary:', JSON.stringify({ ...volSummary, conflicts: volSummary.conflicts.length, errors: volSummary.errors.length }));
  } else {
    console.log(`[Import] File not found: ${volFile}`);
  }
}

main()
  .catch((err) => {
    console.error('[Import] Error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
