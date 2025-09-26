# SkyBox to QuickBooks Online Integration

A production-ready Node.js application that automatically downloads daily reports from SkyBox (skybox.vividseats.com), parses the CSV data, and creates corresponding invoices in QuickBooks Online.

## Features

- 🔐 **Automated SkyBox Login**: Uses Playwright to handle authentication and maintain session cookies
- 📊 **CSV Processing**: Parses SkyBox reports with proper data validation and normalization
- 💼 **QuickBooks Integration**: Creates invoices via QBO API with idempotency protection
- 🔄 **OAuth Management**: Handles token refresh and automatic credential updates
- 📝 **Comprehensive Logging**: Daily logs with rotation and detailed error reporting
- 🛡️ **Error Handling**: Robust error handling with graceful degradation
- ⚡ **Production Ready**: Designed for automated daily execution via cron

## Prerequisites

- **Node.js 18+** (ES modules support required)
- **QuickBooks Online Account** with API access
- **SkyBox Account** with report access
- **QuickBooks App Registration** (Client ID and Secret)
- **QBO Customers**: All customers from SkyBox CSV must exist in QBO with exact name matches

## Quick Start

### 1. Installation

```bash
git clone <repository-url>
cd skybox-to-qbo
npm install
```

### 2. Environment Configuration

Copy the example environment file and fill in your credentials:

```bash
cp .env.example .env
```

Edit `.env` with your actual values:

```env
# SkyBox Credentials
SKYBOX_USER=your-skybox-username
SKYBOX_PASS=your-skybox-password

# QuickBooks OAuth (get these from your QBO app)
QBO_CLIENT_ID=your-client-id
QBO_CLIENT_SECRET=your-client-secret
QBO_ENV=sandbox  # or 'production'

# QBO Entity IDs (you'll get these after OAuth setup)
QBO_ITEM_ID_TICKETS=555666777
```

### 3. QuickBooks OAuth Setup

Run the OAuth helper to get your refresh token and realm ID:

```bash
npm run auth
```

This will:
1. Start a local server on port 3000
2. Open your browser to complete OAuth flow
3. Automatically update your `.env` file with tokens
4. Exit when complete

### 4. Test the Integration

Test the SkyBox download:

```bash
npm run download
```

Run the full end-to-end process:

### Manual Run
```bash
npm start
```

### Daily Scheduled Run (Recommended)
```bash
npm run schedule
```

For production, set up a cron job to run daily at 11:59 PM:
```bash
# Add to crontab
59 23 * * * cd /path/to/OdysseyTickets && node schedule-daily.js
```

See [SCHEDULING.md](./SCHEDULING.md) for detailed scheduling setup and monitoring.

## 🛡️ Idempotency Protection

The system is designed to be **idempotent** - it can run multiple times safely without creating duplicate invoices:

- **Invoice Check**: Before creating any invoice, the system checks if an invoice with the same `DocNumber` (RefNumber from SkyBox) already exists in QBO
- **Skip Duplicates**: If an invoice already exists, it's skipped with a log message
- **Create New**: Only new invoices (not found in QBO) are created

This means you can safely run the process multiple times per day without worrying about duplicates.

## Project Structure

```
skybox-to-qbo/
├── src/
│   ├── skybox-download.js    # Playwright automation for SkyBox
│   ├── process-csv.js        # CSV parsing and data normalization
│   ├── qbo-client.js         # QuickBooks API client
│   └── run-daily.js          # Main orchestrator
├── auth/
│   ├── qbo-auth.js           # OAuth helper server
│   └── skybox-state.json     # Saved SkyBox cookies (auto-generated)
├── data/
│   └── skybox.csv            # Downloaded CSV (auto-generated)
├── logs/                     # Daily log files with rotation
├── .env.example              # Environment template
├── .env                      # Your configuration (gitignored)
├── package.json
└── README.md
```

## CSV Processing

The application processes SkyBox reports with the following columns:

| Column | Description | Processing |
|--------|-------------|------------|
| CUSTOMER | Customer name | Maps to QBO customer ID |
| TRANSACTION DATE | Sale date | Converts to YYYY-MM-DD format |
| REFNUMBER | Reference number | Used as QBO DocNumber (idempotency key) |
| PO NUMBER | Purchase order | Optional PONumber field |
| BILLTO_* | Billing address | Maps to BillAddr object |
| SHIPTO_* | Shipping address | Maps to ShipAddr object |
| REP | Sales rep | Included in PrivateNote |
| SHIP METHOD | Shipping method | Included in PrivateNote |
| ITEM | Item description | Used for invoice line description |
| QTY | Quantity | Defaults to 1 if missing |
| DESCRIPTION | Line description | Used for invoice line |
| PRICE | Amount | Parsed as numeric value |

### Processing Rules

- **Skip unsold items**: Rows where CUSTOMER = "unsold"
- **Skip zero amounts**: Rows where PRICE ≤ 0
- **Dynamic customer lookup**: Queries QBO to find customer ID by name for each row (with caching for performance)
- **Idempotency**: Uses REFNUMBER as unique identifier to prevent duplicates
- **Address handling**: Builds proper address objects from separate columns

## QuickBooks Integration

### Invoice Creation

Each processed row creates a single-line invoice with:

```json
{
  "DocNumber": "REFNUMBER",
  "TxnDate": "YYYY-MM-DD",
  "CustomerRef": { "value": "customerId" },
  "PONumber": "PO_NUMBER", // optional
  "BillAddr": { /* billing address */ },
  "ShipAddr": { /* shipping address */ }, // optional
  "PrivateNote": "REP: rep | SHIP: method",
  "Line": [{
    "DetailType": "SalesItemLineDetail",
    "Amount": price,
    "Description": "description",
    "SalesItemLineDetail": {
      "ItemRef": { "value": "itemId" },
      "Qty": quantity,
      "UnitPrice": price,
      "TaxCodeRef": { "value": "NON" }
    }
  }]
}
```

### Idempotency Protection

- **Primary**: QBO enforces unique DocNumber (REFNUMBER)
- **Secondary**: Application queries existing invoices before creation
- **Result**: Safe to run multiple times without creating duplicates

## Automation

### Daily Cron Job

Set up a cron job to run daily at 11:59 PM:

```bash
# Edit crontab
crontab -e

# Add this line (adjust path as needed)
59 23 * * * cd /path/to/skybox-to-qbo && /usr/bin/node src/run-daily.js >> logs/cron.log 2>&1
```

### Log Rotation

The application automatically:
- Creates daily log files in `logs/run-YYYY-MM-DD.log`
- Keeps only the last 30 log files
- Includes detailed error reporting and processing summaries

## Error Handling

### Common Issues

1. **SkyBox Login Failed**
   - Check credentials in `.env`
   - Verify SkyBox account access
   - Clear `auth/skybox-state.json` to force fresh login

2. **QBO Token Expired**
   - Application automatically refreshes tokens
   - Check QBO app configuration
   - Re-run OAuth setup if needed

3. **Customer Not Found**
   - Verify customer exists in QBO with exact name match
   - Check customer names in CSV match QBO customer names exactly
   - Ensure customer is active in QBO

4. **Missing Item ID**
   - Verify `QBO_ITEM_ID_TICKETS` in `.env`
   - Check item exists in QBO
   - Ensure item is active and available

### Debugging

Enable detailed logging by running individual components:

```bash
# Test SkyBox download only
node src/skybox-download.js

# Test CSV processing only
node src/process-csv.js

# Test QBO client only
node src/qbo-client.js
```

## Security Considerations

- **Credentials**: Never commit `.env` file to version control
- **Cookies**: SkyBox session cookies are stored locally and gitignored
- **Tokens**: QBO refresh tokens are automatically rotated and updated
- **Network**: All API calls use HTTPS
- **Rate Limiting**: Built-in delays to respect API limits

## API Limits

- **SkyBox**: No documented limits, but includes delays between requests
- **QuickBooks**: 500 requests per app per company per day (sandbox: 100)
- **Token Refresh**: Automatic handling with exponential backoff

## Support

### Logs

Check daily logs in `logs/` directory for detailed processing information:

```bash
# View today's log
tail -f logs/run-$(date +%Y-%m-%d).log

# View all logs
ls -la logs/
```

### Common Commands

```bash
# Full process
npm start

# Download only
npm run download

# OAuth setup
npm run auth

# Test individual components
node src/skybox-download.js
node src/process-csv.js
node src/qbo-client.js
```

## License

MIT License - see LICENSE file for details.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## Changelog

### v1.0.0
- Initial release
- SkyBox CSV download automation
- QuickBooks Online invoice creation
- OAuth token management
- Daily log rotation
- Comprehensive error handling
