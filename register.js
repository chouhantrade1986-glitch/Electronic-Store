(function () {
  const AUTH_STORAGE_KEY = "electromart_auth_v1";
  const PROFILE_STORAGE_KEY = "electromart_profile_v1";
  const LOCAL_USERS_KEY = "electromart_local_users_v1";

  const registerForm = document.getElementById("registerForm");
  const registerName = document.getElementById("registerName");
  const registerMobile = document.getElementById("registerMobile");
  const registerEmail = document.getElementById("registerEmail");
  const registerCountryCode = document.getElementById("registerCountryCode");
  const registerPassword = document.getElementById("registerPassword");
  const registerOtpSection = document.getElementById("registerOtpSection");
  const registerOtp = document.getElementById("registerOtp");
  const registerOtpAssist = document.getElementById("registerOtpAssist");
  const registerSubmitBtn = document.getElementById("registerSubmitBtn");
  const backToSigninLink = document.getElementById("backToSigninLink");
  const authMessage = document.getElementById("authMessage");

  // Parse redirect target
  const params = new URLSearchParams(window.location.search);
  const redirectTarget = (() => {
    const raw = String(params.get("redirect") || "").trim();
    const validator = window.ElectroMartSafeRedirect;
    if (validator && typeof validator.sanitizeRedirectTarget === "function") {
      return validator.sanitizeRedirectTarget(raw, "index.html");
    }
    if (!raw || /^(https?:|\/\/|javascript:)/i.test(raw)) return "index.html";
    if (!/^[a-z0-9\-_/?.=&.]+$/i.test(raw)) return "index.html";
    return raw;
  })();

  if (backToSigninLink && redirectTarget && redirectTarget !== "index.html") {
    backToSigninLink.href = `login.html?redirect=${encodeURIComponent(redirectTarget)}`;
  }

  function setMessage(msg, isError = false) {
    if (!authMessage) return;
    authMessage.textContent = msg;
    authMessage.className = `auth-message ${isError ? "error" : "success"}`;
  }

  function clearMessage() {
    if (!authMessage) return;
    authMessage.textContent = "";
    authMessage.className = "auth-message";
  }

  // Password Visibility Toggle
  const pwdToggles = document.querySelectorAll(".amz-toggle-pwd-btn");
  pwdToggles.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-target");
      const input = document.getElementById(targetId);
      if (!input) return;
      const isPwd = input.type === "password";
      input.type = isPwd ? "text" : "password";
      btn.setAttribute("title", isPwd ? "Hide password" : "Show password");
      btn.setAttribute("aria-label", isPwd ? "Hide password" : "Show password");
    });
  });

  let otpRequested = false;
  let simulatedOtp = "123456";
  let backendRegisterChallengeId = "";

  if (registerForm) {
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearMessage();

      const name = String(registerName.value || "").trim();
      const localMobile = String(registerMobile.value || "").replace(/\D/g, "");
      const email = String(registerEmail.value || "").trim();
      const password = String(registerPassword.value || "");
      const social = window.EMAuthSocial || null;
      const country = social ? social.selectedCountry(registerCountryCode) : { dial: "+91", iso: "IN" };
      const mobile = localMobile ? country.dial + localMobile : "";

      if (!name) {
        setMessage("Enter your name", true);
        registerName.focus();
        return;
      }

      if (!localMobile || localMobile.length < 7 || localMobile.length > 15) {
        setMessage("Enter a valid mobile number with 7 to 15 digits for the selected country", true);
        registerMobile.focus();
        return;
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setMessage("Please enter a valid email address", true);
        registerEmail.focus();
        return;
      }

      if (!email) {
        setMessage("Enter your email address", true);
        registerEmail.focus();
        return;
      }

      if (!password || password.length < 6) {
        setMessage("Passwords must be at least 6 characters", true);
        registerPassword.focus();
        return;
      }

      // Step 1: Request OTP
      if (!otpRequested) {
        try {
          const response = await fetch("/api/auth/otp/request", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ purpose: "register", channel: email ? "email" : "sms", name, email, mobile, countryCode: country.dial, password })
          });
          const payload = await response.json();
          if (response.ok && payload.challengeId) {
            backendRegisterChallengeId = payload.challengeId;
            otpRequested = true;
            registerOtpSection.style.display = "block";
            registerOtpAssist.textContent = payload.otpPreview
              ? `Verification code: ${payload.otpPreview}`
              : `A verification code was sent to ${payload.destinationMasked || email}.`;
            registerSubmitBtn.textContent = "Create your ElectroMart account";
            setMessage("Enter the verification code to finish creating your account");
            setTimeout(() => registerOtp.focus(), 100);
            return;
          }
          if (response.status !== 404 && response.status !== 503) {
            throw new Error(payload.message || "Account creation could not be started.");
          }
        } catch (error) {
          if (!(error instanceof TypeError)) {
            setMessage(error.message || "Account creation could not be started.", true);
            return;
          }
          // Network unavailable: retain the local preview registration flow.
        }
        otpRequested = true;
        simulatedOtp = String(Math.floor(100000 + Math.random() * 900000));
        registerOtpSection.style.display = "block";
        registerOtpAssist.textContent = `Demo verification code sent to ${country.dial} ${localMobile}: ${simulatedOtp}`;
        registerSubmitBtn.textContent = "Create your ElectroMart account";
        setMessage(`We sent a 6-digit verification code to ${country.dial} ${localMobile}`);
        setTimeout(() => {
          registerOtp.focus();
        }, 100);
        return;
      }

      // Step 2: Verify OTP and Register
      const enteredOtp = String(registerOtp.value || "").trim();
      if (!enteredOtp) {
        setMessage("Please enter the 6-digit verification code", true);
        registerOtp.focus();
        return;
      }

      if (!backendRegisterChallengeId && enteredOtp !== simulatedOtp && enteredOtp !== "123456") {
        setMessage("Invalid verification code. Please check and try again.", true);
        registerOtp.focus();
        return;
      }

      registerSubmitBtn.disabled = true;
      registerSubmitBtn.textContent = "Creating account...";

      try {
        if (backendRegisterChallengeId) {
          const response = await fetch("/api/auth/otp/verify", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ purpose: "register", challengeId: backendRegisterChallengeId, code: enteredOtp })
          });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.message || "The verification code could not be confirmed.");
          const session = window.ElectroMartAuth.createSession(payload, email || mobile, false);
          window.ElectroMartAuth.persistSession(session);
          const profile = { name: payload.user.name, email: payload.user.email, phone: payload.user.mobile };
          localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
          setMessage("Account created successfully! Redirecting...", false);
          setTimeout(() => { window.location.href = redirectTarget; }, 400);
          return;
        }
        // Save to local storage users
        const localUsers = JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || "[]");
        const existing = localUsers.find(u => u.mobile === mobile || (email && u.email && u.email.toLowerCase() === email.toLowerCase()));

        if (existing) {
          setMessage("An account with this mobile or email already exists. Please Sign in instead.", true);
          registerSubmitBtn.disabled = false;
          registerSubmitBtn.textContent = "Create your ElectroMart account";
          return;
        }

        const newUser = {
          id: `user_${Date.now()}`,
          name,
          mobile,
          email: email || `${mobile}@electromart.local`,
          password,
          role: "customer",
          createdAt: new Date().toISOString()
        };

        localUsers.push(newUser);
        localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(localUsers));

        // Create active session
        const session = {
          authenticated: true,
          id: newUser.id,
          role: "customer",
          authMode: "local-preview",
          user: {
            name: newUser.name,
            email: newUser.email,
            mobile: newUser.mobile
          },
          expiresAt: Date.now() + 86400000
        };

        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));

        const profile = {
          name: newUser.name,
          email: newUser.email,
          phone: newUser.mobile
        };
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));

        setMessage("Account created successfully! Redirecting...", false);

        window.dispatchEvent(new Event("storage"));
        window.dispatchEvent(new CustomEvent("electromart:auth-changed", { detail: session }));

        setTimeout(() => {
          window.location.href = redirectTarget;
        }, 400);
      } catch (err) {
        setMessage(err.message || "An error occurred while creating your account.", true);
        registerSubmitBtn.disabled = false;
        registerSubmitBtn.textContent = "Create your ElectroMart account";
      }
    });
  }
})();
