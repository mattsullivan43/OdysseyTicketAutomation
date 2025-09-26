# Daily Scheduling Setup

This guide explains how to set up daily automated processing at 11:59 PM to prevent duplicate invoices.

## 🛡️ Idempotency Protection

The system is designed to be **idempotent** - it can run multiple times safely without creating duplicate invoices. Here's how it works:

1. **Invoice Check**: Before creating any invoice, the system checks if an invoice with the same `DocNumber` (RefNumber from SkyBox) already exists in QBO
2. **Skip Duplicates**: If an invoice already exists, it's skipped with a log message
3. **Create New**: Only new invoices (not found in QBO) are created

## 📅 Scheduling Options

### Option 1: Cron Job (Linux/macOS)

Add this line to your crontab to run daily at 11:59 PM:

```bash
# Edit crontab
crontab -e

# Add this line (replace /path/to/OdysseyTickets with your actual path)
59 23 * * * cd /path/to/OdysseyTickets && node schedule-daily.js
```

### Option 2: Windows Task Scheduler

1. Open Task Scheduler
2. Create Basic Task
3. Set trigger: Daily at 11:59 PM
4. Set action: Start a program
   - Program: `node`
   - Arguments: `schedule-daily.js`
   - Start in: `C:\path\to\OdysseyTickets`

### Option 3: Cloud Hosting (Heroku, Railway, etc.)

Most cloud platforms support scheduled jobs:

**Heroku Scheduler:**
```bash
# Add Heroku Scheduler addon
heroku addons:create scheduler:standard

# Add job: node schedule-daily.js
# Schedule: Daily at 11:59 PM UTC
```

**Railway:**
- Use Railway's cron job feature
- Command: `node schedule-daily.js`
- Schedule: `59 23 * * *`

## 📊 Monitoring & Logs

### Daily Logs
- **Location**: `/logs/run-YYYY-MM-DD.log`
- **Content**: Detailed processing steps, errors, and results
- **Retention**: Last 30 days (auto-rotated)

### Daily Summaries
- **Location**: `/logs/daily-summary-YYYY-MM-DD.json`
- **Content**: Processing statistics and results
- **Format**: JSON for easy parsing

### Error Reports
- **Location**: `/logs/daily-error-YYYY-MM-DD.json`
- **Content**: Error details when processing fails
- **Format**: JSON with stack traces

## 🧪 Testing the Schedule

### Test the Scheduler
```bash
npm run schedule
```

### Test Idempotency
```bash
# Run twice - second run should skip all invoices
npm run schedule
npm run schedule
```

### Check Logs
```bash
# View today's log
tail -f logs/run-$(date +%Y-%m-%d).log

# View summary
cat logs/daily-summary-$(date +%Y-%m-%d).json
```

## 🔧 Configuration

### Environment Variables
Make sure these are set in your `.env` file:

```env
# SkyBox credentials
SKYBOX_USER=your_email@example.com
SKYBOX_PASS=your_password

# QBO credentials
QBO_CLIENT_ID=your_client_id
QBO_CLIENT_SECRET=your_client_secret
QBO_REDIRECT=your_redirect_uri
QBO_REALMID=your_realm_id
QBO_REFRESH=your_refresh_token
QBO_ENVIRONMENT=sandbox
QBO_ITEM_ID_TICKETS=your_item_id

# File paths
SKYBOX_OUT=./data/skybox.csv
```

### Timezone Considerations
- The scheduler runs at 11:59 PM in the server's timezone
- Make sure your server timezone is correct
- QBO transactions will use the date from SkyBox CSV

## 🚨 Troubleshooting

### Common Issues

1. **Permission Denied**
   ```bash
   chmod +x schedule-daily.js
   ```

2. **Node Not Found**
   - Use full path to node: `/usr/bin/node` or `/usr/local/bin/node`
   - Or use `nvm` to manage Node.js versions

3. **Environment Variables Not Loaded**
   - Ensure `.env` file is in the project root
   - Check file permissions

4. **Log Directory Missing**
   ```bash
   mkdir -p logs
   ```

### Monitoring Commands

```bash
# Check if process is running
ps aux | grep "schedule-daily"

# Check cron logs (Linux)
tail -f /var/log/cron

# Check system logs
journalctl -u your-service-name
```

## 📈 Performance

- **Typical Runtime**: 30-60 seconds for 20-50 invoices
- **Memory Usage**: ~50-100MB
- **Network**: Downloads CSV + API calls to QBO
- **Storage**: Logs rotate automatically (30 days retention)

## 🔒 Security

- Store credentials in `.env` file (never commit to git)
- Use production QBO credentials for live environment
- Monitor logs for any suspicious activity
- Consider using environment-specific configurations

## 📞 Support

If you encounter issues:

1. Check the daily logs in `/logs/`
2. Verify environment variables
3. Test manually with `npm run schedule`
4. Check QBO API limits and quotas
