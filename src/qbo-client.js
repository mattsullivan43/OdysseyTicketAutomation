import { readFileSync, writeFileSync, existsSync } from 'fs';
import dotenv from 'dotenv';

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from project root
dotenv.config({ path: join(__dirname, '..', '.env') });

/**
 * QuickBooks Online API client
 */
class QBOClient {
  constructor() {
    this.baseUrl = process.env.QBO_ENV === 'production' 
      ? 'https://quickbooks.api.intuit.com'
      : 'https://sandbox-quickbooks.api.intuit.com';
    this.realmId = process.env.QBO_REALMID;
    this.clientId = process.env.QBO_CLIENT_ID;
    this.clientSecret = process.env.QBO_CLIENT_SECRET;
    this.refreshToken = process.env.QBO_REFRESH;
    this.accessToken = null;
    this.tokenExpiry = null;
  }

  /**
   * Get current access token, refreshing if necessary
   * @returns {Promise<string>} Valid access token
   */
  async getAccessToken() {
    // Check if we have a valid token
    if (this.accessToken && this.tokenExpiry && Date.now() < this.tokenExpiry) {
      return this.accessToken;
    }

    // Refresh the token
    await this.refreshAccessToken();
    return this.accessToken;
  }

  /**
   * Refresh the access token using the refresh token
   */
  async refreshAccessToken() {
    try {
      console.log('🔄 Refreshing QBO access token...');

      // Token endpoints are the same for both sandbox and production
      const tokenUrl = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
      
      // Create Basic Auth header with client credentials
      const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
      
      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json',
          'Authorization': `Basic ${credentials}`
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: this.refreshToken
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Token refresh failed: ${response.status} ${errorText}`);
      }

      const data = await response.json();
      
      this.accessToken = data.access_token;
      this.tokenExpiry = Date.now() + (data.expires_in * 1000) - 60000; // 1 minute buffer

      // Update refresh token if provided (Intuit rotates them)
      if (data.refresh_token) {
        this.refreshToken = data.refresh_token;
        this.updateEnvFile('QBO_REFRESH', data.refresh_token);
        console.log('💾 Updated refresh token in .env file');
      }

      console.log('✅ Access token refreshed successfully');
      
    } catch (error) {
      console.error('❌ Failed to refresh access token:', error);
      throw new Error(`Token refresh failed: ${error.message}`);
    }
  }

  /**
   * Update a value in the .env file
   * @param {string} key - Environment variable key
   * @param {string} value - New value
   */
  updateEnvFile(key, value) {
    try {
      const envPath = '.env';
      let envContent = '';
      
      if (existsSync(envPath)) {
        envContent = readFileSync(envPath, 'utf8');
      }
      
      // Update or add the key
      const lines = envContent.split('\n');
      let found = false;
      
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith(`${key}=`)) {
          lines[i] = `${key}=${value}`;
          found = true;
          break;
        }
      }
      
      if (!found) {
        lines.push(`${key}=${value}`);
      }
      
      writeFileSync(envPath, lines.join('\n'));
      
    } catch (error) {
      console.warn(`⚠️  Could not update .env file: ${error.message}`);
    }
  }

  /**
   * Make an authenticated request to the QBO API
   * @param {string} endpoint - API endpoint
   * @param {Object} options - Fetch options
   * @returns {Promise<Object>} API response
   */
  async makeRequest(endpoint, options = {}) {
    const accessToken = await this.getAccessToken();
    
    const url = `${this.baseUrl}/v3/company/${this.realmId}${endpoint}`;
    
    const defaultOptions = {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }
    };

    const response = await fetch(url, { ...defaultOptions, ...options });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`QBO API request failed: ${response.status} ${response.statusText} - ${errorText}`);
    }

    return await response.json();
  }

  /**
   * Query for an invoice by document number
   * @param {string} docNumber - Document number to search for
   * @returns {Promise<Object|null>} Invoice object if found, null otherwise
   */
  async queryInvoiceByDocNumber(docNumber) {
    try {
      console.log(`🔍 Checking for existing invoice: ${docNumber}`);
      
      const query = `SELECT Id, DocNumber FROM Invoice WHERE DocNumber = '${docNumber}'`;
      
    const response = await this.makeRequest(`/query?query=${encodeURIComponent(query)}`, {
      method: 'GET'
    });

      const invoices = response.QueryResponse?.Invoice || [];
      
      if (invoices.length > 0) {
        console.log(`✅ Found existing invoice: ${docNumber}`);
        return invoices[0];
      } else {
        console.log(`📝 No existing invoice found: ${docNumber}`);
        return null;
      }
      
    } catch (error) {
      console.error(`❌ Error querying invoice ${docNumber}:`, error);
      throw error;
    }
  }

  /**
   * Create a new invoice in QuickBooks Online
   * @param {Object} invoiceData - Normalized invoice data
   * @returns {Promise<Object>} Created invoice object
   */
  async createInvoice(invoiceData) {
    try {
      console.log(`📝 Creating invoice: ${invoiceData.refNumber}`);
      
      // Build the invoice payload
      const payload = {
        DocNumber: invoiceData.refNumber,
        TxnDate: invoiceData.txnDate,
        CustomerRef: {
          value: invoiceData.customerId
        },
        Line: [{
          DetailType: 'SalesItemLineDetail',
          Amount: invoiceData.amount,
          Description: invoiceData.description,
          SalesItemLineDetail: {
            ItemRef: {
              value: invoiceData.itemId
            },
            Qty: invoiceData.qty,
            UnitPrice: invoiceData.amount,
            TaxCodeRef: {
              value: 'NON'
            }
          }
        }]
      };

      // Add optional fields if present
      if (invoiceData.poNumber) {
        payload.PONumber = invoiceData.poNumber;
      }

      if (invoiceData.billAddr) {
        payload.BillAddr = invoiceData.billAddr;
      }

      if (invoiceData.shipAddr) {
        payload.ShipAddr = invoiceData.shipAddr;
      }

      if (invoiceData.privateNote) {
        payload.PrivateNote = invoiceData.privateNote;
      }

      const response = await this.makeRequest('/invoice?minorversion=75', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      const createdInvoice = response.Invoice;
      
      if (createdInvoice) {
        console.log(`✅ Invoice created successfully: ${invoiceData.refNumber} (ID: ${createdInvoice.Id})`);
        return createdInvoice;
      } else {
        throw new Error('No invoice returned in response');
      }
      
    } catch (error) {
      console.error(`❌ Error creating invoice ${invoiceData.refNumber}:`, error);
      throw error;
    }
  }

  /**
   * Process a single invoice (check if exists, create if not)
   * @param {Object} invoiceData - Normalized invoice data
   * @returns {Promise<Object>} Result object with status and details
   */
  async processInvoice(invoiceData) {
    try {
      // Check if invoice already exists
      const existingInvoice = await this.queryInvoiceByDocNumber(invoiceData.refNumber);
      
      if (existingInvoice) {
        return {
          status: 'skipped',
          reason: 'already_exists',
          invoice: existingInvoice,
          refNumber: invoiceData.refNumber
        };
      }

      // Create new invoice
      const createdInvoice = await this.createInvoice(invoiceData);
      
      return {
        status: 'created',
        invoice: createdInvoice,
        refNumber: invoiceData.refNumber
      };
      
    } catch (error) {
      return {
        status: 'failed',
        error: error.message,
        refNumber: invoiceData.refNumber
      };
    }
  }
}

// Export singleton instance
export const qboClient = new QBOClient();

// Export class for testing
export { QBOClient };

// Run if called directly for testing
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('🧪 Testing QBO client...');
  
  qboClient.getAccessToken()
    .then(token => {
      console.log('✅ Access token obtained successfully');
      console.log('🔍 Testing invoice query...');
      return qboClient.queryInvoiceByDocNumber('TEST123');
    })
    .then(result => {
      console.log('Query result:', result);
    })
    .catch(error => {
      console.error('💥 Test failed:', error.message);
      process.exit(1);
    });
}
