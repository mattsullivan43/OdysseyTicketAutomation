import { parse } from 'csv-parse/sync';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from project root
dotenv.config({ path: join(__dirname, '..', '.env') });

/**
 * Customer cache to avoid repeated QBO lookups
 */
const customerCache = new Map();

/**
 * Get customer ID from QBO by customer name
 * This will query QBO to find the customer ID dynamically
 * @param {string} customerName - Customer name from CSV
 * @returns {Promise<string|null>} Customer ID or null if not found
 */
async function getCustomerIdByName(customerName) {
  // Check cache first
  if (customerCache.has(customerName)) {
    const cachedId = customerCache.get(customerName);
    console.log(`💾 Using cached customer: ${customerName} (ID: ${cachedId})`);
    return cachedId;
  }
  // Import qboClient here to avoid circular dependency
  const { qboClient } = await import('./qbo-client.js');
  
  try {
    console.log(`🔍 Looking up customer: ${customerName}`);
    
    // Query QBO for customer by display name (use LIKE to handle special characters)
    const query = `SELECT Id, DisplayName FROM Customer WHERE DisplayName LIKE '%${customerName}%'`;
    
    const response = await qboClient.makeRequest(`/query?query=${encodeURIComponent(query)}`, {
      method: 'GET'
    });

    const customers = response.QueryResponse?.Customer || [];
    
    if (customers.length > 0) {
      const customerId = customers[0].Id;
      console.log(`✅ Found customer: ${customerName} (ID: ${customerId})`);
      
      // Cache the result
      customerCache.set(customerName, customerId);
      
      return customerId;
    } else {
      console.log(`⚠️  Customer not found in QBO: ${customerName}`);
      
      // Cache the null result to avoid repeated failed lookups
      customerCache.set(customerName, null);
      
      return null;
    }
    
  } catch (error) {
    console.error(`❌ Error looking up customer ${customerName}:`, error);
    return null;
  }
}

/**
 * Parse a date string and format as YYYY-MM-DD
 * @param {string} dateStr - Date string from CSV
 * @returns {string} Formatted date string
 */
function parseDate(dateStr) {
  if (!dateStr || dateStr.trim() === '') {
    throw new Error('Empty date string');
  }
  
  try {
    // Try parsing various date formats
    const date = new Date(dateStr.trim());
    
    if (isNaN(date.getTime())) {
      throw new Error('Invalid date');
    }
    
    // Format as YYYY-MM-DD
    return date.toISOString().split('T')[0];
  } catch (error) {
    throw new Error(`Could not parse date "${dateStr}": ${error.message}`);
  }
}

/**
 * Parse price string and convert to number
 * @param {string} priceStr - Price string like "$25.94"
 * @returns {number} Numeric price
 */
function parsePrice(priceStr) {
  if (!priceStr || priceStr.trim() === '') {
    return 0;
  }
  
  // Remove currency symbols and commas
  const cleanPrice = priceStr.replace(/[$,]/g, '');
  const price = Number(cleanPrice);
  
  if (isNaN(price)) {
    throw new Error(`Could not parse price "${priceStr}"`);
  }
  
  return price;
}

/**
 * Build address object from CSV columns
 * @param {Object} row - CSV row object
 * @param {string} prefix - Address prefix ('BILLTO' or 'SHIPTO')
 * @returns {Object|null} Address object or null if no address data
 */
function buildAddress(row, prefix) {
  const line1 = row[`${prefix} LINE1`]?.trim();
  const line2 = row[`${prefix} LINE2`]?.trim();
  const city = row[`${prefix} CITY`]?.trim();
  const state = row[`${prefix} STATE`]?.trim();
  const postalCode = row[`${prefix} POSTAL CODE`]?.trim();
  const country = row[`${prefix} COUNTRY`]?.trim();
  
  // Only create address if we have at least line1 or city
  if (!line1 && !city) {
    return null;
  }
  
  const address = {};
  
  if (line1) address.Line1 = line1;
  if (line2) address.Line2 = line2;
  if (city) address.City = city;
  if (state) address.CountrySubDivisionCode = state;
  if (postalCode) address.PostalCode = postalCode;
  if (country) address.Country = country;
  
  return address;
}

/**
 * Process a single CSV row into a normalized invoice object
 * @param {Object} row - CSV row object
 * @param {number} rowIndex - Row index for error reporting
 * @returns {Promise<Object|null>} Normalized invoice object or null if row should be skipped
 */
async function processRow(row, rowIndex) {
  try {
    // Get customer name
    const customerName = row['Customer']?.trim();
    if (!customerName) {
      console.log(`⚠️  Row ${rowIndex + 1}: Missing customer name, skipping`);
      return null;
    }
    
    // Skip unsold items
    if (customerName.toLowerCase() === 'unsold') {
      console.log(`⏭️  Row ${rowIndex + 1}: Unsold item, skipping`);
      return null;
    }
    
    // Get reference number (required)
    const refNumber = row['RefNumber']?.trim();
    if (!refNumber) {
      console.log(`⚠️  Row ${rowIndex + 1}: Missing REFNUMBER, skipping`);
      return null;
    }
    
    // Parse transaction date
    let txnDate;
    try {
      txnDate = parseDate(row['Transaction Date']);
    } catch (error) {
      console.log(`⚠️  Row ${rowIndex + 1}: ${error.message}, skipping`);
      return null;
    }
    
    // Parse price
    let amount;
    try {
      amount = parsePrice(row['Price']);
    } catch (error) {
      console.log(`⚠️  Row ${rowIndex + 1}: ${error.message}, skipping`);
      return null;
    }
    
    // Skip zero or negative amounts
    if (amount <= 0) {
      console.log(`⏭️  Row ${rowIndex + 1}: Zero or negative amount (${amount}), skipping`);
      return null;
    }
    
    // Get PO number (optional)
    const poNumber = row['PO Number']?.trim();
    const finalPoNumber = (poNumber && poNumber !== 'N/A') ? poNumber : undefined;
    
    // Parse quantity
    const qty = Number(row['QTY'] || 1) || 1;
    
    // Get description
    const description = row['Description']?.trim() || 'Ticket Sale';
    
    // Get rep and ship method for private note
    const rep = row['Rep']?.trim() || 'N/A';
    const shipMethod = row['Ship Method']?.trim() || 'N/A';
    const privateNote = `REP: ${rep} | SHIP: ${shipMethod}`;
    
    // Look up customer ID in QBO
    const customerId = await getCustomerIdByName(customerName);
    if (!customerId) {
      console.log(`⚠️  Row ${rowIndex + 1}: Customer "${customerName}" not found in QBO, skipping`);
      return null;
    }
    
    // Build addresses
    const billAddr = buildAddress(row, 'BILLTO');
    const shipAddr = buildAddress(row, 'SHIPTO');
    
    // Return normalized invoice object
    return {
      refNumber,
      txnDate,
      poNumber: finalPoNumber,
      customerId,
      billAddr,
      shipAddr,
      itemId: process.env.QBO_ITEM_ID_TICKETS,
      qty,
      amount,
      description,
      privateNote
    };
    
  } catch (error) {
    console.log(`❌ Row ${rowIndex + 1}: Error processing row: ${error.message}`);
    return null;
  }
}

/**
 * Process the SkyBox CSV file and return normalized invoice objects
 * @param {string} csvPath - Path to the CSV file
 * @returns {Promise<Array>} Array of normalized invoice objects
 */
export async function processSkyBoxCSV(csvPath) {
  try {
    console.log(`📄 Reading CSV file: ${csvPath}`);
    
    // Read and parse CSV
    const csvContent = readFileSync(csvPath, 'utf8');
    const records = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true
    });
    
    console.log(`📊 Found ${records.length} rows in CSV`);
    
    // Debug: Show the first record's field names
    if (records.length > 0) {
      console.log(`🔍 CSV field names: ${Object.keys(records[0]).join(', ')}`);
    }
    
    // Process each row
    const invoices = [];
    let processedCount = 0;
    let skippedCount = 0;
    
    for (let i = 0; i < records.length; i++) {
      const invoice = await processRow(records[i], i);
      if (invoice) {
        invoices.push(invoice);
        processedCount++;
      } else {
        skippedCount++;
      }
    }
    
    console.log(`✅ Processed ${processedCount} invoices, skipped ${skippedCount} rows`);
    
    return invoices;
    
  } catch (error) {
    console.error('❌ Error processing CSV:', error);
    throw new Error(`Failed to process CSV file: ${error.message}`);
  }
}

// Run if called directly for testing
if (import.meta.url === `file://${process.argv[1]}`) {
  const csvPath = process.env.SKYBOX_OUT || './data/skybox.csv';
  
  processSkyBoxCSV(csvPath)
    .then(invoices => {
      console.log(`\n📋 Sample invoice object:`);
      console.log(JSON.stringify(invoices[0], null, 2));
    })
    .catch(error => {
      console.error('💥 Processing failed:', error.message);
      process.exit(1);
    });
}
