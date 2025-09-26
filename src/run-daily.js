import { downloadSkyBoxReport } from './skybox-download.js';
import { processSkyBoxCSV } from './process-csv.js';
import { qboClient } from './qbo-client.js';
import { writeFileSync, readdirSync, unlinkSync, existsSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from project root
dotenv.config({ path: join(__dirname, '..', '.env') });

/**
 * Log rotation - keep only the last 30 log files
 */
function rotateLogs() {
  const logsDir = './logs';
  
  if (!existsSync(logsDir)) {
    return;
  }
  
  try {
    const logFiles = readdirSync(logsDir)
      .filter(file => file.startsWith('run-') && file.endsWith('.log'))
      .map(file => ({
        name: file,
        path: join(logsDir, file),
        mtime: statSync(join(logsDir, file)).mtime
      }))
      .sort((a, b) => b.mtime - a.mtime); // Sort by modification time, newest first
    
    // Keep only the last 30 files
    if (logFiles.length > 30) {
      const filesToDelete = logFiles.slice(30);
      filesToDelete.forEach(file => {
        try {
          unlinkSync(file.path);
          console.log(`🗑️  Deleted old log file: ${file.name}`);
        } catch (error) {
          console.warn(`⚠️  Could not delete log file ${file.name}: ${error.message}`);
        }
      });
    }
  } catch (error) {
    console.warn(`⚠️  Could not rotate log files: ${error.message}`);
  }
}

/**
 * Write log entry to daily log file
 * @param {string} message - Log message
 * @param {string} level - Log level (INFO, ERROR, etc.)
 */
function writeLog(message, level = 'INFO') {
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] ${level}: ${message}\n`;
  
  // Also log to console
  console.log(message);
  
  // Write to daily log file
  const today = new Date().toISOString().split('T')[0];
  const logFile = `./logs/run-${today}.log`;
  
  try {
    writeFileSync(logFile, logEntry, { flag: 'a' });
  } catch (error) {
    console.warn(`⚠️  Could not write to log file: ${error.message}`);
  }
}

/**
 * Main daily processing function
 */
async function runDaily() {
  const startTime = new Date();
  writeLog('🚀 Starting daily SkyBox to QBO processing...');
  
  // Rotate old log files
  rotateLogs();
  
  let csvPath = null;
  let invoices = [];
  let results = {
    total: 0,
    created: 0,
    skipped: 0,
    failed: 0,
    errors: []
  };
  
  try {
    // Step 1: Download SkyBox report
    writeLog('📥 Step 1: Downloading SkyBox report...');
    csvPath = await downloadSkyBoxReport();
    writeLog(`✅ Downloaded CSV to: ${csvPath}`);
    
    // Step 2: Process CSV
    writeLog('📊 Step 2: Processing CSV...');
    invoices = await processSkyBoxCSV(csvPath);
    results.total = invoices.length;
    writeLog(`✅ Processed ${invoices.length} invoices from CSV`);
    
    if (invoices.length === 0) {
      writeLog('ℹ️  No invoices to process, exiting');
      return results;
    }
    
    // Step 3: Process each invoice
    writeLog('💼 Step 3: Processing invoices in QBO...');
    
    for (let i = 0; i < invoices.length; i++) {
      const invoice = invoices[i];
      const progress = `(${i + 1}/${invoices.length})`;
      
      try {
        writeLog(`🔄 ${progress} Processing invoice: ${invoice.refNumber}`);
        
        const result = await qboClient.processInvoice(invoice);
        
        switch (result.status) {
          case 'created':
            results.created++;
            writeLog(`✅ ${progress} Created invoice: ${invoice.refNumber}`);
            break;
            
          case 'skipped':
            results.skipped++;
            writeLog(`⏭️  ${progress} Skipped existing invoice: ${invoice.refNumber}`);
            break;
            
          case 'failed':
            results.failed++;
            results.errors.push({
              refNumber: invoice.refNumber,
              error: result.error
            });
            writeLog(`❌ ${progress} Failed to process invoice: ${invoice.refNumber} - ${result.error}`);
            break;
        }
        
      } catch (error) {
        results.failed++;
        results.errors.push({
          refNumber: invoice.refNumber,
          error: error.message
        });
        writeLog(`❌ ${progress} Unexpected error processing invoice: ${invoice.refNumber} - ${error.message}`, 'ERROR');
      }
      
      // Small delay to avoid rate limiting
      if (i < invoices.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    
  } catch (error) {
    writeLog(`💥 Fatal error during processing: ${error.message}`, 'ERROR');
    results.errors.push({
      refNumber: 'SYSTEM',
      error: error.message
    });
  }
  
  // Step 4: Generate summary
  const endTime = new Date();
  const duration = Math.round((endTime - startTime) / 1000);
  
  writeLog('📋 Processing Summary:');
  writeLog(`   Total rows processed: ${results.total}`);
  writeLog(`   Invoices created: ${results.created}`);
  writeLog(`   Invoices skipped (existing): ${results.skipped}`);
  writeLog(`   Invoices failed: ${results.failed}`);
  writeLog(`   Processing time: ${duration} seconds`);
  
  if (results.errors.length > 0) {
    writeLog('❌ Errors encountered:');
    results.errors.forEach((error, index) => {
      writeLog(`   ${index + 1}. ${error.refNumber}: ${error.error}`, 'ERROR');
    });
  }
  
  writeLog('🎉 Daily processing completed!');
  
  return results;
}

/**
 * Handle process termination gracefully
 */
function setupGracefulShutdown() {
  const signals = ['SIGINT', 'SIGTERM', 'SIGQUIT'];
  
  signals.forEach(signal => {
    process.on(signal, () => {
      writeLog(`🛑 Received ${signal}, shutting down gracefully...`);
      process.exit(0);
    });
  });
  
  process.on('uncaughtException', (error) => {
    writeLog(`💥 Uncaught exception: ${error.message}`, 'ERROR');
    writeLog(error.stack, 'ERROR');
    process.exit(1);
  });
  
  process.on('unhandledRejection', (reason, promise) => {
    writeLog(`💥 Unhandled rejection at: ${promise}, reason: ${reason}`, 'ERROR');
    process.exit(1);
  });
}

// Main execution
if (import.meta.url === `file://${process.argv[1]}`) {
  setupGracefulShutdown();
  
  runDaily()
    .then(results => {
      const exitCode = results.failed > 0 ? 1 : 0;
      process.exit(exitCode);
    })
    .catch(error => {
      writeLog(`💥 Fatal error: ${error.message}`, 'ERROR');
      process.exit(1);
    });
}

export { runDaily };
