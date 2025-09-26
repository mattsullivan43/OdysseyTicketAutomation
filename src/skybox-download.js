import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from project root
dotenv.config({ path: join(__dirname, '..', '.env') });

/**
 * Downloads the latest SkyBox reports CSV
 * @returns {Promise<string>} Path to the downloaded CSV file
 */
export async function downloadSkyBoxReport() {
  const browser = await chromium.launch({ 
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  const context = await browser.newContext({
    acceptDownloads: true
  });
  
  const page = await context.newPage();
  
  try {
    console.log('🌐 Navigating to SkyBox...');
    await page.goto('https://skybox.vividseats.com');
    
    // Load saved cookies if they exist
    const stateFile = process.env.SKYBOX_STATE;
    if (existsSync(stateFile)) {
      try {
        const cookies = JSON.parse(readFileSync(stateFile, 'utf8'));
        await context.addCookies(cookies);
        console.log('🍪 Loaded saved cookies');
      } catch (error) {
        console.log('⚠️  Could not load saved cookies, will login fresh');
      }
    }
    
    // Navigate to login page
    console.log('🔐 Navigating to login page...');
    await page.goto('https://skybox.vividseats.com/login');
    await page.waitForLoadState('networkidle');
    
    // Check if we need to login
    const isLoggedIn = await page.locator('#user-logout-link, a[id*="logout"], [id*="logout"]').count() > 0;
    
    if (!isLoggedIn) {
      console.log('🔐 Logging in to SkyBox...');
      
      // Step 1: Enter email
      await page.fill('input[name="email"], input[type="email"], input#email', process.env.SKYBOX_USER);
      await page.click('button[type="submit"], button:has-text("Next")');
      
      // Wait for password field to appear
      await page.waitForSelector('input[type="password"], input[name="password"]', { timeout: 10000 });
      
      // Step 2: Enter password
      await page.fill('input[type="password"], input[name="password"]', process.env.SKYBOX_PASS);
      await page.click('button[type="submit"], button:has-text("Sign In"), button:has-text("Login")');
      
      // Wait for login to complete
      await page.waitForURL('**/dashboard**', { timeout: 30000 }).catch(async () => {
        // If URL doesn't change, wait a bit and check if logout link exists
        await page.waitForTimeout(5000);
        const logoutExists = await page.locator('#user-logout-link, a[id*="logout"], [id*="logout"]').count() > 0;
        if (!logoutExists) {
          throw new Error('Login failed - logout link not found');
        }
      });
      
      console.log('✅ Login successful');
      
      // Save cookies for future use
      const cookies = await context.cookies();
      writeFileSync(stateFile, JSON.stringify(cookies, null, 2));
      console.log('💾 Saved login cookies');
    } else {
      console.log('✅ Already logged in');
    }
    
    // Navigate to Reports section
    console.log('📊 Navigating to Reports tab...');
    
    // Click on Reports tab
    await page.click('text=Reports', { timeout: 10000 });
    await page.waitForTimeout(2000);
    
    // Navigate directly to QB Invoices report
    console.log('📊 Navigating directly to QB Invoices report...');
    await page.goto('https://skybox.vividseats.com/reports/36');
    await page.waitForTimeout(3000);
    
    // Set Transaction Date filter to Yesterday
    console.log('📅 Setting date filter to Yesterday...');
    try {
      // Look for Transaction Date filter
      const dateFilter = page.locator('text=Transaction Date').first();
      await dateFilter.click({ timeout: 10000 });
      
      // Try to click Yesterday, fallback to Today
      const yesterdayButton = page.locator('text=Yesterday').first();
      const todayButton = page.locator('text=Today').first();
      
      if (await yesterdayButton.isVisible({ timeout: 5000 })) {
        await yesterdayButton.click();
        console.log('📅 Set filter to Yesterday');
      } else if (await todayButton.isVisible({ timeout: 5000 })) {
        await todayButton.click();
        console.log('📅 Set filter to Today (Yesterday not available)');
      } else {
        console.log('⚠️  Could not find date filter options, proceeding with current selection');
      }
    } catch (error) {
      console.log('⚠️  Could not set date filter:', error.message);
    }
    
    // Click Apply button
    console.log('🔄 Applying filters...');
    const applyButton = page.locator('button:has-text("Apply")').first();
    await applyButton.click();
    
    // Wait for results to load
    await page.waitForTimeout(3000);
    
    // Download CSV
    console.log('📥 Downloading CSV...');
    const downloadPromise = page.waitForEvent('download');
    
    // Click CSV download button
    const csvButton = page.locator('button:has-text("CSV"), a:has-text("CSV"), [text="CSV"]').first();
    await csvButton.click();
    
    const download = await downloadPromise;
    
    // Save the downloaded file
    const outputPath = process.env.SKYBOX_OUT;
    await download.saveAs(outputPath);
    
    console.log(`✅ CSV downloaded successfully to: ${outputPath}`);
    
    return outputPath;
    
  } catch (error) {
    console.error('❌ Error downloading SkyBox report:', error);
    throw new Error(`Failed to download SkyBox report: ${error.message}`);
  } finally {
    await browser.close();
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  downloadSkyBoxReport()
    .then(path => {
      console.log(`🎉 Download completed: ${path}`);
      process.exit(0);
    })
    .catch(error => {
      console.error('💥 Download failed:', error.message);
      process.exit(1);
    });
}
