$ErrorActionPreference = "Stop"
if ($PSVersionTable.PSVersion.Major -ge 7) {
  $PSNativeCommandUseErrorActionPreference = $false
}
$env:NODE_NO_WARNINGS = "1"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root "backend"
$dbPath = Join-Path $backendDir "src\\data\\db.json"
$dbBackupPath = Join-Path $backendDir "src\\data\\db.json.bak"
$tempRoot = if ([string]::IsNullOrWhiteSpace([string]$env:TEMP)) { $root } else { $env:TEMP }

function New-FileSnapshot {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [Parameter(Mandatory = $true)]
    [string]$Label
  )

  $snapshot = [ordered]@{
    path = $Path
    existed = Test-Path $Path
    snapshotPath = $null
  }

  if ($snapshot.existed) {
    $snapshot.snapshotPath = Join-Path $tempRoot ("electromart-" + $Label + "-" + [guid]::NewGuid().ToString() + ".snapshot")
    Copy-Item -Path $Path -Destination $snapshot.snapshotPath -Force
  }

  return [pscustomobject]$snapshot
}

function Restore-FileSnapshot {
  param(
    [Parameter(Mandatory = $true)]
    $Snapshot
  )

  if ($Snapshot.existed) {
    if ($Snapshot.snapshotPath -and (Test-Path $Snapshot.snapshotPath)) {
      Copy-Item -Path $Snapshot.snapshotPath -Destination $Snapshot.path -Force
    }
  } elseif (Test-Path $Snapshot.path) {
    Remove-Item -Path $Snapshot.path -Force -ErrorAction SilentlyContinue
  }

  if ($Snapshot.snapshotPath -and (Test-Path $Snapshot.snapshotPath)) {
    Remove-Item -Path $Snapshot.snapshotPath -Force -ErrorAction SilentlyContinue
  }
}

function Get-PageCheck {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [Parameter(Mandatory = $true)]
    [string]$Page
  )

  $response = Invoke-WebRequest -Uri $Url -UseBasicParsing
  $title = ""
  if ($response.Content -match "<title>([^<]+)</title>") {
    $title = $Matches[1]
  }

  return [pscustomobject]@{
    page = $Page
    status = [int]$response.StatusCode
    title = $title
  }
}

function Invoke-RestMethodWithRetry {
  param(
    [Parameter(Mandatory = $true)]
    [scriptblock]$Request,
    [int]$MaxAttempts = 3,
    [int]$RetryDelayMs = 250
  )

  $attempt = 0
  while ($true) {
    try {
      return & $Request
    }
    catch {
      $attempt += 1
      $message = [string]$_.Exception.Message
      $isTransientConnectionError =
        ($message -match "expected to be kept alive was closed by the server") -or
        ($message -match "Unable to connect to the remote server") -or
        ($message -match "forcibly closed by the remote host")

      if ($attempt -ge $MaxAttempts -or -not $isTransientConnectionError) {
        throw
      }

      Start-Sleep -Milliseconds ($RetryDelayMs * $attempt)
    }
  }
}

function Post-Json {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [Parameter(Mandatory = $true)]
    $Body,
    [hashtable]$Headers = @{}
  )

  return Invoke-RestMethodWithRetry -Request {
    Invoke-RestMethod -Uri $Url -Method Post -Headers $Headers -DisableKeepAlive -ContentType "application/json" -Body ($Body | ConvertTo-Json -Depth 10)
  }
}

function Get-ApiErrorPayload {
  param(
    [Parameter(Mandatory = $true)]
    [System.Management.Automation.ErrorRecord]$ErrorRecord
  )

  $responseBody = [string]$ErrorRecord.ErrorDetails.Message
  if ([string]::IsNullOrWhiteSpace($responseBody)) {
    $response = $ErrorRecord.Exception.Response
    if (-not $response) {
      throw $ErrorRecord
    }

    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    $responseBody = $reader.ReadToEnd()
  }

  try {
    return ($responseBody | ConvertFrom-Json -ErrorAction Stop)
  }
  catch {
    throw $ErrorRecord
  }
}

function Post-OrderWithOtp {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ApiBaseUrl,
    [Parameter(Mandatory = $true)]
    [hashtable]$Body,
    [hashtable]$Headers = @{}
  )

  try {
    return Post-Json -Url ($ApiBaseUrl + "/orders") -Headers $Headers -Body $Body
  }
  catch {
    $orderError = $_
    $orderFailure = Get-ApiErrorPayload -ErrorRecord $orderError
    if ([string]$orderFailure.code -ne "ORDER_OTP_REQUIRED") {
      throw $orderError
    }

    $otpChannel = "whatsapp"
    $challenge = Post-Json -Url ($ApiBaseUrl + "/orders/otp/request") -Headers $Headers -Body @{
      purpose = "order"
      orderTotal = $orderFailure.orderTotal
      paymentMethod = [string]$Body.paymentMethod
      channel = $otpChannel
    }
    if (-not $challenge.challengeId -or -not $challenge.otpPreview) {
      throw "Order smoke requires a transaction OTP challenge and simulated OTP preview."
    }

    $Body.orderOtpChallengeId = [string]$challenge.challengeId
    $Body.orderOtpCode = [string]$challenge.otpPreview
    $Body.otpChannel = [string]$challenge.channel
    return Post-Json -Url ($ApiBaseUrl + "/orders") -Headers $Headers -Body $Body
  }
}

function Patch-Json {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [Parameter(Mandatory = $true)]
    $Body,
    [hashtable]$Headers = @{}
  )

  return Invoke-RestMethodWithRetry -Request {
    Invoke-RestMethod -Uri $Url -Method Patch -Headers $Headers -DisableKeepAlive -ContentType "application/json" -Body ($Body | ConvertTo-Json -Depth 10)
  }
}

function Invoke-OtpLogin {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ApiBaseUrl,
    [Parameter(Mandatory = $true)]
    [string]$EmailOrMobile,
    [Parameter(Mandatory = $true)]
    [string]$Password
  )

  try {
    $otpRequest = Post-Json -Url ($ApiBaseUrl + "/auth/otp/request") -Body @{
      purpose = "login"
      channel = "email"
      emailOrMobile = $EmailOrMobile
      password = $Password
    }
  }
  catch {
    $response = $_.Exception.Response
    if (-not $response) {
      throw
    }

    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    $responseBody = $reader.ReadToEnd()
    $payload = $responseBody | ConvertFrom-Json
    if ($response.StatusCode.value__ -ne 429 -or -not $payload.resendAvailableAt) {
      throw
    }

    $retryAt = [datetime]$payload.resendAvailableAt
    $delayMs = [math]::Max(0, [int](($retryAt - (Get-Date)).TotalMilliseconds)) + 250
    Start-Sleep -Milliseconds $delayMs
    $otpRequest = Post-Json -Url ($ApiBaseUrl + "/auth/otp/request") -Body @{
      purpose = "login"
      channel = "email"
      emailOrMobile = $EmailOrMobile
      password = $Password
    }
  }

  if (-not $otpRequest.challengeId -or -not $otpRequest.otpPreview) {
    throw "OTP login requires simulated OTP preview for $EmailOrMobile."
  }

  return Post-Json -Url ($ApiBaseUrl + "/auth/otp/verify") -Body @{
    purpose = "login"
    challengeId = [string]$otpRequest.challengeId
    code = [string]$otpRequest.otpPreview
    emailOrMobile = $EmailOrMobile
    password = $Password
  }
}

function Invoke-AdminOtpLogin {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ApiBaseUrl,
    [Parameter(Mandatory = $true)]
    [string]$EmailOrMobile,
    [Parameter(Mandatory = $true)]
    [string]$Password
  )

  $loginBody = @{
    emailOrMobile = $EmailOrMobile
    password = $Password
    otpChannel = "email"
  }

  try {
    return Post-Json -Url ($ApiBaseUrl + "/auth/admin/login") -Body $loginBody
  }
  catch {
    $loginError = $_
    $challenge = Get-ApiErrorPayload -ErrorRecord $loginError
    if ([string]$challenge.code -ne "ADMIN_2FA_REQUIRED") {
      throw $loginError
    }
    if (-not $challenge.challengeId -or -not $challenge.otpPreview) {
      throw "Admin smoke login requires a two-factor challenge and simulated OTP preview."
    }

    $loginBody.otpChallengeId = [string]$challenge.challengeId
    $loginBody.otpCode = [string]$challenge.otpPreview
    return Post-Json -Url ($ApiBaseUrl + "/auth/admin/login") -Body $loginBody
  }
}

function Wait-HttpAvailable {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [int]$TimeoutSeconds = 30
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $response = Invoke-WebRequest -Uri $Url -UseBasicParsing
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        return
      }
    }
    catch {
      Start-Sleep -Milliseconds 500
      continue
    }

    Start-Sleep -Milliseconds 500
  }

  throw "Timed out waiting for $Url"
}

function Reset-SmokeOtpChallenges {
  param(
    [Parameter(Mandatory = $true)]
    [string]$DbPath
  )

  $dbRaw = Get-Content -Path $DbPath -Raw -Encoding UTF8
  $db = $dbRaw | ConvertFrom-Json
  $hasChallenges = ($db.PSObject.Properties.Name -contains "authOtpChallenges") -and ($db.authOtpChallenges -is [System.Array])
  if ($hasChallenges -and $db.authOtpChallenges.Count -eq 0) {
    # Keep going: we also normalize phone verification pending state for deterministic smoke runs.
  }

  $db | Add-Member -NotePropertyName authOtpChallenges -NotePropertyValue @() -Force

  if (($db.PSObject.Properties.Name -contains "users") -and ($db.users -is [System.Array])) {
    foreach ($user in $db.users) {
      if (-not $user) {
        continue
      }

      $phone = $null
      if ($user.PSObject.Properties.Name -contains "phoneVerification") {
        $phone = $user.phoneVerification
      }

      if (-not $phone) {
        $phone = [ordered]@{}
        $user | Add-Member -NotePropertyName phoneVerification -NotePropertyValue $phone -Force
      }

      $phone | Add-Member -NotePropertyName pendingCode -NotePropertyValue "" -Force
      $phone | Add-Member -NotePropertyName pendingMobile -NotePropertyValue "" -Force
      $phone | Add-Member -NotePropertyName pendingExpiresAt -NotePropertyValue $null -Force
      $phone | Add-Member -NotePropertyName lastRequestedAt -NotePropertyValue $null -Force
      $phone | Add-Member -NotePropertyName failedAttempts -NotePropertyValue 0 -Force
      $phone | Add-Member -NotePropertyName lockedUntil -NotePropertyValue $null -Force
    }
  }

  $dbSerialized = $db | ConvertTo-Json -Depth 100
  Set-ContentWithRetry -Path $DbPath -Value $dbSerialized -Encoding UTF8
}

function Set-ContentWithRetry {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Path,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Value,
    [string]$Encoding = "UTF8",
    [int]$MaxRetries = 8,
    [int]$RetryDelayMs = 250
  )

  $attempt = 0
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  while ($true) {
    try {
      if ($Encoding -ieq "UTF8" -or $Encoding -ieq "utf8NoBOM") {
        [System.IO.File]::WriteAllText($Path, $Value, $utf8NoBom)
      } else {
        Set-Content -Path $Path -Value $Value -Encoding $Encoding
      }
      return
    }
    catch {
      $attempt += 1
      if ($attempt -ge $MaxRetries) {
        throw
      }
      Start-Sleep -Milliseconds $RetryDelayMs
    }
  }
}

$dbSnapshot = New-FileSnapshot -Path $dbPath -Label "db-smoke"
$dbBackupSnapshot = New-FileSnapshot -Path $dbBackupPath -Label "db-smoke-backup"

$backendProcess = $null
$frontendProcess = $null
$backendStdOutLog = Join-Path $tempRoot ("electromart-backend-stdout-" + [guid]::NewGuid().ToString() + ".log")
$backendStdErrLog = Join-Path $tempRoot ("electromart-backend-stderr-" + [guid]::NewGuid().ToString() + ".log")
$frontendStdOutLog = Join-Path $tempRoot ("electromart-frontend-stdout-" + [guid]::NewGuid().ToString() + ".log")
$frontendStdErrLog = Join-Path $tempRoot ("electromart-frontend-stderr-" + [guid]::NewGuid().ToString() + ".log")
$nodeExecutable = (Get-Command node -ErrorAction Stop).Source
Reset-SmokeOtpChallenges -DbPath $dbPath

try {
  $backendProcess = Start-Process -FilePath $nodeExecutable `
    -ArgumentList "src/server.js" `
    -WorkingDirectory $backendDir `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $backendStdOutLog `
    -RedirectStandardError $backendStdErrLog
  $frontendProcess = Start-Process -FilePath $nodeExecutable `
    -ArgumentList "qa-static-server.js" `
    -WorkingDirectory $root `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardOutput $frontendStdOutLog `
    -RedirectStandardError $frontendStdErrLog

  try {
    Wait-HttpAvailable -Url "http://127.0.0.1:4000/api/health" -TimeoutSeconds 30
    Wait-HttpAvailable -Url "http://127.0.0.1:5500/index.html" -TimeoutSeconds 30
  }
  catch {
    $backendState = if ($backendProcess) {
      if ($backendProcess.HasExited) { "Exited ($($backendProcess.ExitCode))" } else { "Running" }
    } else { "not-started" }
    $frontendState = if ($frontendProcess) {
      if ($frontendProcess.HasExited) { "Exited ($($frontendProcess.ExitCode))" } else { "Running" }
    } else { "not-started" }
    $backendOutput = ""
    if (Test-Path $backendStdErrLog) {
      $backendOutput += (Get-Content -Path $backendStdErrLog -Raw -ErrorAction SilentlyContinue)
    }
    if (Test-Path $backendStdOutLog) {
      if (-not [string]::IsNullOrWhiteSpace($backendOutput)) { $backendOutput += "`n" }
      $backendOutput += (Get-Content -Path $backendStdOutLog -Raw -ErrorAction SilentlyContinue)
    }
    $frontendOutput = ""
    if (Test-Path $frontendStdErrLog) {
      $frontendOutput += (Get-Content -Path $frontendStdErrLog -Raw -ErrorAction SilentlyContinue)
    }
    if (Test-Path $frontendStdOutLog) {
      if (-not [string]::IsNullOrWhiteSpace($frontendOutput)) { $frontendOutput += "`n" }
      $frontendOutput += (Get-Content -Path $frontendStdOutLog -Raw -ErrorAction SilentlyContinue)
    }
    $backendOutput = [string]$backendOutput
    $frontendOutput = [string]$frontendOutput
    $backendOutput = if ($backendOutput.Length -gt 2000) { $backendOutput.Substring(0, 2000) + "...(truncated)" } else { $backendOutput }
    $frontendOutput = if ($frontendOutput.Length -gt 2000) { $frontendOutput.Substring(0, 2000) + "...(truncated)" } else { $frontendOutput }

    throw ("{0}`nBackendProcessState: {1}`nBackendOutput: {2}`nFrontendProcessState: {3}`nFrontendOutput: {4}" -f $_.Exception.Message, $backendState, $backendOutput, $frontendState, $frontendOutput)
  }

  $result = [ordered]@{}
  $result.health = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/health"
  $result.metrics = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/metrics"

  $pages = @(
    "index.html",
    "auth.html",
    "products.html",
    "product-detail.html",
    "cart.html",
    "checkout.html",
    "orders.html",
    "account.html",
    "admin-dashboard.html",
    "invoice.html"
  )
  $result.pages = @($pages | ForEach-Object {
    Get-PageCheck -Url ("http://127.0.0.1:5500/" + $_) -Page $_
  })

  $adminLogin = Invoke-AdminOtpLogin -ApiBaseUrl "http://127.0.0.1:4000/api" -EmailOrMobile "admin@electromart.com" -Password "Admin@123"
  $customerLogin = Invoke-OtpLogin -ApiBaseUrl "http://127.0.0.1:4000/api" -EmailOrMobile "customer@electromart.com" -Password "Customer@123"
  $adminHeaders = @{ Authorization = "Bearer $($adminLogin.token)" }
  $customerHeaders = @{ Authorization = "Bearer $($customerLogin.token)" }

  $adminMe = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/auth/me" -Headers $adminHeaders
  $customerMe = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/auth/me" -Headers $customerHeaders
  $products = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/products"
  $allProducts = @($products.products)
  $smokeOrderProductIdForCleanup = $null
  $smokeProduct = $allProducts | Where-Object { [string]$_.id -eq "1" -and [double]($_.stock) -ge 2 } | Select-Object -First 1
  if (-not $smokeProduct) {
    $smokeProduct = $allProducts | Where-Object {
      [double]($_.stock) -ge 2 -and ([string]$_.status).ToLowerInvariant() -eq "active"
    } | Select-Object -First 1
  }
  if (-not $smokeProduct) {
    $orderSku = "SMOKE-ORDER-" + (Get-Date -Format "yyyyMMddHHmmss")
    $smokeProduct = Post-Json -Url "http://127.0.0.1:4000/api/products" -Headers $adminHeaders -Body @{
      sku = $orderSku
      name = "Smoke Order Product"
      brand = "QA"
      category = "accessory"
      segment = "b2c"
      price = 599
      listPrice = 799
      stock = 5
      rating = 4.1
      moq = 1
      status = "active"
      fulfillment = "fbm"
      featured = $false
      keywords = @("smoke", "order")
      collections = @("accessory")
      description = "Temporary smoke product for order flow checks"
      image = "https://example.com/smoke-order-product.jpg"
      images = @("https://example.com/smoke-order-product.jpg")
    }
    $smokeOrderProductIdForCleanup = $smokeProduct.id
  }
  $smokeProductId = [string]$smokeProduct.id
  $product1 = Invoke-RestMethod -Uri ("http://127.0.0.1:4000/api/products/" + $smokeProductId)

  $phoneReq = Post-Json -Url "http://127.0.0.1:4000/api/auth/phone-verification/request" -Body @{} -Headers $customerHeaders
  $phoneConfirm = Post-Json -Url "http://127.0.0.1:4000/api/auth/phone-verification/confirm" -Body @{
    code = [string]$phoneReq.otpPreview
  } -Headers $customerHeaders
  $testNotification = Post-Json -Url "http://127.0.0.1:4000/api/auth/test-notification" -Body @{} -Headers $customerHeaders

  $orderA = Post-OrderWithOtp -ApiBaseUrl "http://127.0.0.1:4000/api" -Headers $customerHeaders -Body @{
    items = @(@{ productId = $smokeProductId; quantity = 1 })
    shippingAddress = "Jaipur, Rajasthan"
    paymentMethod = "cod"
  }
  $paymentA = Post-Json -Url "http://127.0.0.1:4000/api/payments/intent" -Headers $customerHeaders -Body @{
    orderId = $orderA.id
    method = "cod"
  }
  $adminOrderUpdate = Patch-Json -Url ("http://127.0.0.1:4000/api/admin/orders/" + $orderA.id + "/status") -Headers $adminHeaders -Body @{
    status = "shipped"
  }

  $orderB = Post-OrderWithOtp -ApiBaseUrl "http://127.0.0.1:4000/api" -Headers $customerHeaders -Body @{
    items = @(@{ productId = $smokeProductId; quantity = 1 })
    shippingAddress = "Jaipur, Rajasthan"
    paymentMethod = "cod"
  }
  $cancelB = Patch-Json -Url ("http://127.0.0.1:4000/api/orders/" + $orderB.id + "/cancel") -Headers $customerHeaders -Body @{
    reason = "Changed my mind"
  }
  $customerOrders = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/orders/my" -Headers $customerHeaders
  $customerNotifications = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/orders/notifications?limit=20" -Headers $customerHeaders

  $testSku = "SMOKE-SKU-" + (Get-Date -Format "yyyyMMddHHmmss")
  $createdProduct = Post-Json -Url "http://127.0.0.1:4000/api/products" -Headers $adminHeaders -Body @{
    sku = $testSku
    name = "Smoke Test Product"
    brand = "QA"
    category = "accessory"
    segment = "b2c"
    price = 499
    listPrice = 699
    stock = 0
    rating = 4.2
    moq = 1
    status = "active"
    fulfillment = "fbm"
    featured = $false
    keywords = @("smoke", "qa")
    collections = @("accessory")
    description = "Smoke verification product"
    image = "https://example.com/smoke-product.jpg"
    images = @("https://example.com/smoke-product.jpg")
  }

  $backInStockCreate = Post-Json -Url ("http://127.0.0.1:4000/api/products/" + $createdProduct.id + "/back-in-stock-request") -Body @{
    email = "customer@electromart.com"
    name = "Demo Customer"
    quantityDesired = 1
  }
  $backInStockListBefore = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/back-in-stock/requests" -Headers $adminHeaders

  $updatedProduct = Invoke-RestMethod -Uri ("http://127.0.0.1:4000/api/products/" + $createdProduct.id) -Method Put -Headers $adminHeaders -ContentType "application/json" -Body (@{
    id = $createdProduct.id
    sku = $createdProduct.sku
    name = "Smoke Test Product Updated"
    brand = "QA"
    category = "accessory"
    segment = "b2c"
    price = 549
    listPrice = 749
    stock = 5
    rating = 4.3
    moq = 1
    status = "active"
    fulfillment = "fbm"
    featured = $true
    keywords = @("smoke", "qa", "updated")
    collections = @("accessory")
    description = "Updated smoke verification product"
    image = "https://example.com/smoke-product.jpg"
    images = @("https://example.com/smoke-product.jpg")
  } | ConvertTo-Json -Depth 10)

  $clonedProduct = Invoke-RestMethod -Uri ("http://127.0.0.1:4000/api/products/" + $createdProduct.id + "/clone") -Method Post -Headers $adminHeaders
  Invoke-WebRequest -Uri ("http://127.0.0.1:4000/api/products/" + $clonedProduct.id) -Method Delete -Headers $adminHeaders -UseBasicParsing | Out-Null
  Invoke-WebRequest -Uri ("http://127.0.0.1:4000/api/products/" + $createdProduct.id) -Method Delete -Headers $adminHeaders -UseBasicParsing | Out-Null
  if ($smokeOrderProductIdForCleanup) {
    Invoke-WebRequest -Uri ("http://127.0.0.1:4000/api/products/" + $smokeOrderProductIdForCleanup) -Method Delete -Headers $adminHeaders -UseBasicParsing | Out-Null
  }

  $backInStockListAfter = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/back-in-stock/requests" -Headers $adminHeaders
  $requestId = @($backInStockListAfter.requests | Where-Object { $_.productId -eq $createdProduct.id } | Select-Object -First 1).id
  $backInStockStatus = $null
  if ($requestId) {
    $backInStockStatus = Patch-Json -Url ("http://127.0.0.1:4000/api/admin/back-in-stock/requests/" + $requestId + "/status") -Headers $adminHeaders -Body @{
      status = "closed"
    }
  }

  $dashboard = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/dashboard" -Headers $adminHeaders
  $users = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/users" -Headers $adminHeaders
  $orders = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/orders" -Headers $adminHeaders
  $sales = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/sales" -Headers $adminHeaders
  $catalog = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/catalog" -Headers $adminHeaders
  $inventory = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/inventory-settings" -Headers $adminHeaders
  $analytics = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/analytics" -Headers $adminHeaders
  $orderNotifications = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/order-notifications" -Headers $adminHeaders
  $phoneAutomation = Invoke-RestMethod -Uri "http://127.0.0.1:4000/api/admin/phone-verification-automation" -Headers $adminHeaders

  $razorpayChecksSkipped = $false
  Push-Location $backendDir
  try {
    $hasRazorpayKeyId = -not [string]::IsNullOrWhiteSpace([string]$env:RAZORPAY_KEY_ID)
    $hasRazorpayKeySecret = -not [string]::IsNullOrWhiteSpace([string]$env:RAZORPAY_KEY_SECRET)
    $runRazorpayChecks = [string]$env:SMOKE_REQUIRE_RAZORPAY -eq "true"
    if ($runRazorpayChecks -and $hasRazorpayKeyId -and $hasRazorpayKeySecret) {
      $razorpaySmokeOutput = (& node src/jobs/runRazorpaySmokeTest.js --amount=1 --method=upi 2>&1) | Out-String
      $razorpaySmokeExit = $LASTEXITCODE

      $resumeSmokeOutput = (& node src/jobs/verifyRazorpayResumeFlow.js 2>&1) | Out-String
      $resumeSmokeExit = $LASTEXITCODE
    } else {
      $razorpayChecksSkipped = $true
      if (-not $runRazorpayChecks) {
        $skipMessage = "Skipped: Set SMOKE_REQUIRE_RAZORPAY=true to enforce Razorpay credential smoke checks."
      } elseif (-not $hasRazorpayKeyId -or -not $hasRazorpayKeySecret) {
        $skipMessage = "Skipped: Razorpay credentials are not configured in the smoke environment."
      } else {
        $skipMessage = "Skipped: Razorpay checks are disabled for this smoke environment."
      }
      $razorpaySmokeOutput = $skipMessage
      $razorpaySmokeExit = 0
      $resumeSmokeOutput = $skipMessage
      $resumeSmokeExit = 0
    }

    $automationDryRunOutput = (& node src/jobs/runPhoneVerificationAutomation.js --dry-run 2>&1) | Out-String
    $automationDryRunExit = $LASTEXITCODE
  }
  finally {
    Pop-Location
  }

  $result.api = [ordered]@{
    adminRole = $adminMe.role
    customerRole = $customerMe.role
    productCount = @($products.products).Count
    product1Name = $product1.name
    phoneVerificationRequested = [bool]$phoneReq.phoneVerification
    phoneVerificationConfirmed = [bool]$phoneConfirm.phoneVerification.isVerified
    testNotificationMessage = $testNotification.message
    orderAId = $orderA.id
    codPaymentAStatus = $paymentA.status
    orderAStatusAfterAdmin = $adminOrderUpdate.status
    orderBId = $orderB.id
    orderBStatusAfterCancel = $cancelB.status
    customerOrdersCount = @($customerOrders.orders).Count
    customerNotificationsCount = @($customerNotifications.notifications).Count
    createdProductId = $createdProduct.id
    updatedProductStock = $updatedProduct.stock
    backInStockCreated = [bool]$backInStockCreate.request
    backInStockRequestsBefore = @($backInStockListBefore.requests).Count
    backInStockRequestsAfter = @($backInStockListAfter.requests).Count
    backInStockDispatchMatched = $updatedProduct.backInStock.matched
    backInStockStatus = if ($backInStockStatus) { $backInStockStatus.message } else { "" }
    clonedProductId = $clonedProduct.id
    dashboardProducts = $dashboard.products
    adminUsersCount = @($users.users).Count
    adminOrdersCount = @($orders.orders).Count
    adminSalesCount = @($sales.sales).Count
    adminCatalogCount = @($catalog.products).Count
    inventoryDefaultThreshold = $inventory.defaultLowStockThreshold
    analyticsHasRevenueSeries = (@($analytics.revenueLast7Days).Count -gt 0)
    adminOrderNotificationsCount = @($orderNotifications.notifications).Count
    phoneAutomationCandidateCount = $phoneAutomation.summary.candidateCount
  }
  $result.jobs = [ordered]@{
    razorpayChecksSkipped = $razorpayChecksSkipped
    razorpayCredentialSmokePassed = ($razorpaySmokeExit -eq 0)
    razorpayCredentialSmokeOutput = $razorpaySmokeOutput.Trim()
    razorpayResumeSmokePassed = ($resumeSmokeExit -eq 0)
    razorpayResumeSmokeOutput = $resumeSmokeOutput.Trim()
    phoneAutomationDryRunPassed = ($automationDryRunExit -eq 0)
    phoneAutomationDryRunOutput = $automationDryRunOutput.Trim()
  }

  $result | ConvertTo-Json -Depth 10
}
finally {
  if ($backendProcess -and -not $backendProcess.HasExited) {
    Stop-Process -Id $backendProcess.Id -Force -ErrorAction SilentlyContinue
  }
  if ($frontendProcess -and -not $frontendProcess.HasExited) {
    Stop-Process -Id $frontendProcess.Id -Force -ErrorAction SilentlyContinue
  }
  foreach ($logPath in @($backendStdOutLog, $backendStdErrLog, $frontendStdOutLog, $frontendStdErrLog)) {
    if ($logPath -and (Test-Path $logPath)) {
      Remove-Item -Path $logPath -Force -ErrorAction SilentlyContinue
    }
  }
  Restore-FileSnapshot -Snapshot $dbSnapshot
  Restore-FileSnapshot -Snapshot $dbBackupSnapshot
}
