# Technical Architecture - SkyBox to QuickBooks Integration

## 🏗️ **System Overview**

### **Architecture Diagram**
```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   SkyBox API    │    │   Your App       │    │ QuickBooks API  │
│                 │    │                  │    │                 │
│ ┌─────────────┐ │    │ ┌──────────────┐ │    │ ┌─────────────┐ │
│ │ Login/CSV   │ │───▶│ │ Playwright   │ │    │ │ OAuth 2.0   │ │
│ │ Download    │ │    │ │ Automation   │ │    │ │ Integration │ │
│ └─────────────┘ │    │ └──────────────┘ │    │ └─────────────┘ │
│                 │    │                  │    │                 │
│                 │    │ ┌──────────────┐ │    │ ┌─────────────┐ │
│                 │    │ │ CSV Parser   │ │───▶│ │ Invoice     │ │
│                 │    │ │ & Processor  │ │    │ │ Creation    │ │
│                 │    │ └──────────────┘ │    │ └─────────────┘ │
└─────────────────┘    └──────────────────┘    └─────────────────┘
```

## 🔧 **Technical Stack**

### **Core Technologies**
- **Runtime**: Node.js 18+ with ES Modules
- **Automation**: Playwright (headless browser)
- **CSV Processing**: csv-parse library
- **HTTP Client**: Native fetch API
- **Authentication**: OAuth 2.0 with refresh tokens
- **Scheduling**: Cron jobs
- **Logging**: File-based with rotation

### **Dependencies**
```json
{
  "playwright": "^1.40.0",
  "dotenv": "^16.3.1", 
  "csv-parse": "^5.5.2",
  "express": "^4.18.2"
}
```

## 🔐 **Security Implementation**

### **Authentication Flow**
1. **OAuth 2.0 Authorization Code Flow**
   - User authorizes via Intuit OAuth
   - App receives authorization code
   - Code exchanged for access/refresh tokens
   - Refresh tokens used for ongoing access

2. **Token Management**
   - Access tokens: 1-hour expiration
   - Refresh tokens: 101-day expiration
   - Automatic token refresh
   - Secure token storage in environment variables

### **Data Security**
- **No permanent storage** of sensitive data
- **Environment variables** for configuration
- **HTTPS only** for all API communications
- **OAuth state parameter** for CSRF protection
- **Input validation** and sanitization

## 📊 **Data Flow**

### **Daily Processing Workflow**
1. **Authentication Check**
   - Verify QBO access token validity
   - Refresh if necessary

2. **SkyBox Data Retrieval**
   - Automated login via Playwright
   - Navigate to reports section
   - Download CSV file
   - Parse and validate data

3. **QuickBooks Integration**
   - Query existing customers
   - Check for duplicate invoices
   - Create new invoices
   - Log all operations

4. **Error Handling**
   - Comprehensive error logging
   - Graceful failure handling
   - Retry mechanisms for transient failures

## 🛡️ **Idempotency & Data Integrity**

### **Duplicate Prevention**
- **DocNumber-based** idempotency
- **Customer lookup** before invoice creation
- **Existing invoice checks** via API
- **Transaction logging** for audit trail

### **Data Validation**
- **CSV structure validation**
- **Required field checks**
- **Data type validation**
- **Business rule enforcement**

## 📝 **Logging & Monitoring**

### **Log Structure**
```
/logs/
├── daily-YYYY-MM-DD.log          # Daily processing logs
├── daily-summary-YYYY-MM-DD.json # Processing summaries
└── error-YYYY-MM-DD.log          # Error-specific logs
```

### **Log Levels**
- **INFO**: Normal operations
- **WARN**: Non-critical issues
- **ERROR**: Processing failures
- **DEBUG**: Detailed troubleshooting

## 🔄 **Error Handling**

### **Error Categories**
1. **Authentication Errors**
   - Token expiration
   - Invalid credentials
   - OAuth failures

2. **Data Errors**
   - Invalid CSV format
   - Missing required fields
   - Customer not found

3. **API Errors**
   - Rate limiting
   - Service unavailability
   - Invalid requests

### **Recovery Strategies**
- **Automatic retry** for transient failures
- **Graceful degradation** for non-critical errors
- **Comprehensive logging** for debugging
- **Manual intervention** alerts for critical failures

## 🚀 **Deployment Architecture**

### **Production Requirements**
- **Node.js 18+** runtime
- **Cron job** scheduling
- **File system** access for logs
- **Internet connectivity** for APIs
- **Environment variable** configuration

### **Scalability Considerations**
- **Single-tenant** architecture
- **Daily batch processing**
- **No concurrent processing** requirements
- **Minimal resource usage**

## 📋 **API Usage Patterns**

### **QuickBooks API Calls**
- **Customer Query**: `GET /v3/company/{realmId}/query`
- **Invoice Creation**: `POST /v3/company/{realmId}/invoice`
- **Invoice Lookup**: `GET /v3/company/{realmId}/invoice/{id}`

### **Rate Limiting**
- **Respects QBO rate limits**
- **Exponential backoff** for retries
- **Batch processing** to minimize API calls

## 🔍 **Testing Strategy**

### **Sandbox Testing**
- **Complete workflow** testing
- **Error scenario** testing
- **Data validation** testing
- **Idempotency** verification

### **Production Readiness**
- **Security review** completed
- **Performance testing** completed
- **Error handling** verified
- **Logging** validated
