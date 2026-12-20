import React from 'react';
import { Sparkles } from 'lucide-react';

export const AIBadge: React.FC<{ label?: string; className?: string }> = ({
  label = 'AI Assisted',
  className = '',
}) => {
  return (
    <span
      title="AI suggestion. You remain responsible."
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 cursor-help ${className}`}
    >
      <Sparkles className="w-3 h-3 text-indigo-500" />
      <span>{label}</span>
    </span>
  );
};

export const Stepper: React.FC<{
  steps: { number: number; title: string; description?: string }[];
  currentStep: number;
  onStepClick?: (step: number) => void;
}> = ({ steps, currentStep, onStepClick }) => {
  return (
    <div className="w-full py-4 border-b border-slate-200 mb-6 bg-white rounded-xl p-4 shadow-2xs">
      <div className="flex items-center justify-between max-w-3xl mx-auto relative">
        {/* Connecting line */}
        <div className="absolute top-4 left-6 right-6 h-0.5 bg-slate-200 -z-0" />

        {steps.map((s) => {
          const isDone = s.number < currentStep;
          const isCurrent = s.number === currentStep;

          return (
            <div
              key={s.number}
              onClick={() => onStepClick && isDone && onStepClick(s.number)}
              className={`flex flex-col items-center relative z-10 text-center ${
                isDone && onStepClick ? 'cursor-pointer' : ''
              }`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                  isCurrent
                    ? 'bg-indigo-600 text-white ring-4 ring-indigo-100 shadow-sm'
                    : isDone
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-400 border-2 border-slate-300'
                }`}
              >
                {isDone ? '✓' : s.number}
              </div>
              <span
                className={`text-xs mt-2 font-medium ${
                  isCurrent ? 'text-indigo-700 font-semibold' : isDone ? 'text-slate-800' : 'text-slate-400'
                }`}
              >
                {s.title}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className = '' }) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center p-8 bg-white rounded-xl border border-dashed border-slate-300 ${className}`}
    >
      {icon && <div className="p-3 bg-slate-50 text-slate-400 rounded-full mb-3">{icon}</div>}
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
