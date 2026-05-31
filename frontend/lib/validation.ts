// Email validation
export const validateEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

// Password validation - minimum 8 characters, at least one uppercase, one lowercase, one number
export const validatePassword = (password: string): { valid: boolean; errors: string[] } => {
  const errors: string[] = [];

  if (password.length < 8) {
    errors.push('Password must be at least 8 characters long');
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }
  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }
  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
};

// Password match validation
export const validatePasswordMatch = (password: string, confirmPassword: string): boolean => {
  return password === confirmPassword;
};

// Company/Vendor name validation
export const validateCompanyName = (name: string): boolean => {
  return name.trim().length >= 2;
};

// Verification code validation (5-6 digits)
export const validateVerificationCode = (code: string): boolean => {
  return /^[0-9]{5,6}$/.test(code);
};

// Generic field validation
export const validateRequired = (value: string): boolean => {
  return value.trim().length > 0;
};

// Form validation result type
export interface FormValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
}

// Login form validation
export const validateLoginForm = (email: string, password: string): FormValidationResult => {
  const errors: Record<string, string> = {};

  if (!email) {
    errors.email = 'Email is required';
  } else if (!validateEmail(email)) {
    errors.email = 'Please enter a valid email address';
  }

  if (!password) {
    errors.password = 'Password is required';
  } else if (password.length < 1) {
    errors.password = 'Password is required';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

// Sign-up form validation
export const validateSignUpForm = (
  email: string,
  password: string,
  confirmPassword: string,
  companyName: string,
  termsAccepted: boolean
): FormValidationResult => {
  const errors: Record<string, string> = {};

  if (!email) {
    errors.email = 'Email is required';
  } else if (!validateEmail(email)) {
    errors.email = 'Please enter a valid email address';
  }

  if (!password) {
    errors.password = 'Password is required';
  } else {
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      errors.password = passwordValidation.errors[0];
    }
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Please confirm your password';
  } else if (!validatePasswordMatch(password, confirmPassword)) {
    errors.confirmPassword = 'Passwords do not match';
  }

  if (!companyName) {
    errors.companyName = 'Company name is required';
  } else if (!validateCompanyName(companyName)) {
    errors.companyName = 'Company name must be at least 2 characters';
  }

  if (!termsAccepted) {
    errors.terms = 'You must accept the terms and conditions';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

// Password reset form validation
export const validatePasswordResetForm = (
  password: string,
  confirmPassword: string
): FormValidationResult => {
  const errors: Record<string, string> = {};

  if (!password) {
    errors.password = 'Password is required';
  } else {
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.valid) {
      errors.password = passwordValidation.errors[0];
    }
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Please confirm your password';
  } else if (!validatePasswordMatch(password, confirmPassword)) {
    errors.confirmPassword = 'Passwords do not match';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};
