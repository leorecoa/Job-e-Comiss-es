import React from 'react';

interface StatsCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
  colorClass?: string;
}

export const StatsCard: React.FC<StatsCardProps> = ({ title, value, subtitle, icon, colorClass = "" }) => {
  return (
    <div className={`${colorClass} ui-owner-metric p-5 rounded-md`}>
      <div className="flex items-center gap-3 mb-3">
        <div className="ui-owner-metric-icon p-2.5 rounded-md">
          {icon}
        </div>
        <p className="ui-owner-help text-xs uppercase tracking-wider font-semibold">{title}</p>
      </div>
      <h3 className="ui-owner-metric-value text-2xl font-semibold font-mono mb-1">{value}</h3>
      {subtitle && <p className="ui-owner-help text-xs">{subtitle}</p>}
    </div>
  );
};
