import React from 'react';

interface FormFieldProps {
  label: string;
  required?: boolean;
  error?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  required = false,
  error,
  description,
  children,
  className = '',
}) => {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label className="block text-xs font-semibold text-slate-700">
        {label}
        {required && <span className="text-rose-500 ml-1">*</span>}
      </label>
      {children}
      {description && !error && <p className="text-[11px] text-slate-500">{description}</p>}
      {error && <p className="text-[11px] text-rose-600 font-medium animate-in fade-in-50">{error}</p>}
    </div>
  );
};
