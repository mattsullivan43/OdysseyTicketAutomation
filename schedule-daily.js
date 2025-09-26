#!/usr/bin/env node

/**
 * Daily scheduler for SkyBox to QBO processing
 * This script can be used with cron to run daily at 11:59 PM
 * 
 * Cron job example:
 * 59 23 * * * cd /path/to/OdysseyTickets && node schedule-daily.js
 */

import { runDaily } from './src/run-daily.js';
import { writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
import dotenv from 'dotenv';
dotenv.config({ path: join(__dirname, '.env') });

async function scheduledRun() {
  const startTime = new Date();
  console.log(`🕐 Scheduled run started at: ${startTime.toISOString()}`);
  
  try {
    const results = await runDaily();
    
    const endTime = new Date();
    const duration = Math.round((endTime - startTime) / 1000);
    
    console.log(`\n📊 Daily Processing Summary:`);
    console.log(`⏱️  Duration: ${duration} seconds`);
    console.log(`📄 Total invoices processed: ${results.total}`);
    console.log(`✅ Created: ${results.created}`);
    console.log(`⏭️  Skipped (already exist): ${results.skipped}`);
    console.log(`❌ Failed: ${results.failed}`);
    
    if (results.errors.length > 0) {
      console.log(`\n❌ Errors:`);
      results.errors.forEach(error => {
        console.log(`  - ${error.refNumber}: ${error.error}`);
      });
    }
    
    // Write summary to file for monitoring
    const summary = {
      timestamp: startTime.toISOString(),
      duration: duration,
      results: results
    };
    
    writeFileSync(
      join(__dirname, 'logs', `daily-summary-${startTime.toISOString().split('T')[0]}.json`),
      JSON.stringify(summary, null, 2)
    );
    
    console.log(`\n✅ Daily processing completed successfully`);
    
    // Exit with appropriate code
    process.exit(results.failed > 0 ? 1 : 0);
    
  } catch (error) {
    const endTime = new Date();
    const duration = Math.round((endTime - startTime) / 1000);
    
    console.error(`\n💥 Daily processing failed after ${duration} seconds:`);
    console.error(error.message);
    
    // Write error summary
    const errorSummary = {
      timestamp: startTime.toISOString(),
      duration: duration,
      error: error.message,
      stack: error.stack
    };
    
    writeFileSync(
      join(__dirname, 'logs', `daily-error-${startTime.toISOString().split('T')[0]}.json`),
      JSON.stringify(errorSummary, null, 2)
    );
    
    process.exit(1);
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  scheduledRun();
}
