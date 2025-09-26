import express from 'express';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from project root
dotenv.config({ path: join(__dirname, '..', '.env') });

const app = express();
const PORT = 3000;

// Add body parsing middleware
app.use(express.urlencoded({ extended: true }));

/**
 * Update a value in the .env file
 * @param {string} key - Environment variable key
 * @param {string} value - New value
 */
function updateEnvFile(key, value) {
  try {
    const envPath = join(__dirname, '..', '.env');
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
    console.log(`✅ Updated ${key} in .env file`);
    
  } catch (error) {
    console.error(`❌ Could not update .env file: ${error.message}`);
    throw error;
  }
}

/**
 * Exchange authorization code for tokens
 * @param {string} code - Authorization code from callback
 * @param {string} realmId - Company realm ID
 * @returns {Promise<Object>} Token response
 */
async function exchangeCodeForTokens(code, realmId) {
  try {
    console.log('🔄 Exchanging authorization code for tokens...');
    
    // Token endpoints are the same for both sandbox and production
    const tokenUrl = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
    
    // Create Basic Auth header with client credentials
    const credentials = Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString('base64');
    
    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
        'Authorization': `Basic ${credentials}`
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: process.env.QBO_REDIRECT
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Token exchange failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    
    if (!data.access_token || !data.refresh_token) {
      throw new Error('Invalid token response: missing access_token or refresh_token');
    }
    
    console.log('✅ Successfully obtained tokens');
    return data;
    
  } catch (error) {
    console.error('❌ Token exchange failed:', error);
    throw error;
  }
}

// Routes

/**
 * Home page - redirect to Intuit OAuth
 */
app.get('/', (req, res) => {
  try {
    const clientId = process.env.QBO_CLIENT_ID;
    const redirectUri = process.env.QBO_REDIRECT;
    
    if (!clientId) {
      return res.status(500).send(`
        <h1>❌ Configuration Error</h1>
        <p>QBO_CLIENT_ID is not set in your .env file.</p>
        <p>Please check your .env file and try again.</p>
      `);
    }
    
    // Generate a random state parameter for security
    const state = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
    
    const scope = 'com.intuit.quickbooks.accounting';
    
    // Build URL with proper parameter encoding
    const params = new URLSearchParams({
      client_id: clientId,
      scope: scope,
      redirect_uri: redirectUri,
      response_type: 'code',
      state: state
    });
    
    // OAuth endpoints are the same for both sandbox and production
    const baseUrl = 'https://appcenter.intuit.com/connect/oauth2';
    
    const authUrl = `${baseUrl}?${params.toString()}`;
    
    console.log('🔗 Redirecting to Intuit OAuth...');
    console.log('🔍 Debug - Client ID:', clientId ? 'SET' : 'NOT SET');
    console.log('🔍 Debug - Client ID Value:', clientId);
    console.log('🔍 Debug - Redirect URI:', redirectUri);
    console.log('🔍 Debug - State:', state);
    console.log('🔍 Debug - Base URL:', baseUrl);
    console.log('🔍 Debug - Params:', params.toString());
    console.log('🔍 Debug - Full URL:', authUrl);
    
    // Show the OAuth URL for manual testing
    res.send(`
      <h1>🔗 QuickBooks OAuth Setup</h1>
      <p><strong>Step 1:</strong> Click the link below to authorize QuickBooks access:</p>
      <p><a href="${authUrl}" target="_blank" style="background: #0077C5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Authorize QuickBooks Access</a></p>
      
      <hr>
      
      <h3>Step 2: Get the Authorization Code</h3>
      <p>After clicking the link above:</p>
      <ol>
        <li>You'll be redirected to QuickBooks OAuth Playground</li>
        <li>Complete the authorization process</li>
        <li>Copy the <strong>Authorization Code</strong> from the playground</li>
        <li>Paste it in the form below</li>
      </ol>
      
      <form action="/manual-callback" method="post" style="margin-top: 20px;">
        <label for="code"><strong>Authorization Code:</strong></label><br>
        <input type="text" id="code" name="code" style="width: 400px; padding: 8px; margin: 10px 0;" placeholder="Paste the authorization code here"><br>
        <label for="realmId"><strong>Company ID (Realm ID):</strong></label><br>
        <input type="text" id="realmId" name="realmId" style="width: 400px; padding: 8px; margin: 10px 0;" placeholder="Paste the Company ID here"><br>
        <button type="submit" style="background: #28a745; color: white; padding: 10px 20px; border: none; border-radius: 5px;">Complete Setup</button>
      </form>
      
      <hr>
      
      <h3>Debug Information:</h3>
      <p><strong>Client ID:</strong> ${clientId ? 'SET' : 'NOT SET'}</p>
      <p><strong>Redirect URI:</strong> ${redirectUri}</p>
      <p><strong>State:</strong> ${state}</p>
      <p><strong>Full OAuth URL:</strong></p>
      <textarea readonly style="width: 100%; height: 100px;">${authUrl}</textarea>
    `);
    
  } catch (error) {
    console.error('❌ Error in home route:', error);
    res.status(500).send(`
      <h1>❌ Error</h1>
      <p>${error.message}</p>
    `);
  }
});

/**
 * OAuth callback handler
 */
app.get('/callback', async (req, res) => {
  try {
    const { code, realmId, state, error } = req.query;
    
    if (error) {
      console.error('❌ OAuth error:', error);
      return res.status(400).send(`
        <h1>❌ OAuth Error</h1>
        <p>Error: ${error}</p>
        <p>Please try again.</p>
      `);
    }
    
    if (!code || !realmId) {
      console.error('❌ Missing code or realmId in callback');
      return res.status(400).send(`
        <h1>❌ Invalid Callback</h1>
        <p>Missing authorization code or realm ID.</p>
        <p>Please try again.</p>
      `);
    }
    
    // Note: In a production app, you'd validate the state parameter here
    // For simplicity, we'll just log it
    console.log('🔐 OAuth state parameter:', state);
    
    console.log(`📝 Received authorization code and realmId: ${realmId}`);
    
    // Exchange code for tokens
    const tokenData = await exchangeCodeForTokens(code, realmId);
    
    // Update .env file with tokens and realm ID
    updateEnvFile('QBO_REALMID', realmId);
    updateEnvFile('QBO_REFRESH', tokenData.refresh_token);
    
    console.log('🎉 QuickBooks Online authorization completed successfully!');
    
    res.send(`
      <h1>🎉 Authorization Successful!</h1>
      <p>Your QuickBooks Online integration has been configured successfully.</p>
      <p><strong>Realm ID:</strong> ${realmId}</p>
      <p><strong>Refresh Token:</strong> ${tokenData.refresh_token.substring(0, 20)}...</p>
      <hr>
      <p>You can now close this browser window and run the main application.</p>
      <p><strong>Next steps:</strong></p>
      <ol>
        <li>Make sure you have set the QBO_CUSTOMER_ID_VIVID, QBO_CUSTOMER_ID_STUBHUB, and QBO_ITEM_ID_TICKETS in your .env file</li>
        <li>Test the download: <code>npm run download</code></li>
        <li>Run the full process: <code>npm start</code></li>
      </ol>
    `);
    
    // Exit the server after successful authorization
    setTimeout(() => {
      console.log('🛑 Shutting down OAuth server...');
      process.exit(0);
    }, 3000);
    
  } catch (error) {
    console.error('❌ Error in callback:', error);
    res.status(500).send(`
      <h1>❌ Authorization Failed</h1>
      <p>Error: ${error.message}</p>
      <p>Please check your configuration and try again.</p>
    `);
  }
});

/**
 * Manual callback handler for OAuth Playground
 */
app.post('/manual-callback', async (req, res) => {
  try {
    const { code, realmId } = req.body;
    
    if (!code || !realmId) {
      return res.status(400).send(`
        <h1>❌ Missing Information</h1>
        <p>Please provide both the Authorization Code and Company ID.</p>
        <p><a href="/">Go back and try again</a></p>
      `);
    }
    
    console.log(`📝 Received manual authorization code and realmId: ${realmId}`);
    
    // Exchange code for tokens
    const tokenData = await exchangeCodeForTokens(code, realmId);
    
    // Update .env file with tokens and realm ID
    updateEnvFile('QBO_REALMID', realmId);
    updateEnvFile('QBO_REFRESH', tokenData.refresh_token);
    
    console.log('🎉 QuickBooks Online authorization completed successfully!');
    
    res.send(`
      <h1>🎉 Authorization Successful!</h1>
      <p>Your QuickBooks Online integration has been configured successfully.</p>
      <p><strong>Realm ID:</strong> ${realmId}</p>
      <p><strong>Refresh Token:</strong> ${tokenData.refresh_token.substring(0, 20)}...</p>
      <hr>
      <p>You can now close this browser window and test your application.</p>
      <p><strong>Next steps:</strong></p>
      <ol>
        <li>Make sure you have set the QBO_ITEM_ID_TICKETS in your .env file</li>
        <li>Test the download: <code>npm run download</code></li>
        <li>Run the full process: <code>npm start</code></li>
      </ol>
    `);
    
    // Exit the server after successful authorization
    setTimeout(() => {
      console.log('🛑 Shutting down OAuth server...');
      process.exit(0);
    }, 5000);
    
  } catch (error) {
    console.error('❌ Error in manual callback:', error);
    res.status(500).send(`
      <h1>❌ Authorization Failed</h1>
      <p>Error: ${error.message}</p>
      <p>Please check your configuration and try again.</p>
      <p><a href="/">Go back and try again</a></p>
    `);
  }
});

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    clientId: process.env.QBO_CLIENT_ID ? 'configured' : 'missing'
  });
});

/**
 * Start the OAuth server
 */
function startServer() {
  console.log('🚀 Starting QuickBooks Online OAuth helper...');
  console.log('');
  console.log('📋 Prerequisites:');
  console.log('   1. Make sure you have filled in QBO_CLIENT_ID and QBO_CLIENT_SECRET in your .env file');
  console.log('   2. Make sure QBO_REDIRECT is set to http://localhost:3000/callback');
  console.log('');
  console.log('🌐 Server will start on http://localhost:3000');
  console.log('📱 Open your browser and navigate to http://localhost:3000 to begin OAuth flow');
  console.log('');
  
  app.listen(PORT, () => {
    console.log(`✅ OAuth server running on http://localhost:${PORT}`);
    console.log('🔗 Open http://localhost:3000 in your browser to start the OAuth process');
  });
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down OAuth server...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n🛑 Shutting down OAuth server...');
  process.exit(0);
});

// Start server if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer();
}

export { startServer };
