import { useEffect, useState } from 'react';
import { getInitialFieldValue, matchesShowWhen } from '../lib/ui.js';

function toFieldValue(field, rawValue) {
  if (field.type === 'checkbox') return Boolean(rawValue);
  if (rawValue == null) return '';
  return String(rawValue);
}

function PluginField({ field, value, onChange }) {
  if (field.type === 'checkbox') {
    return (
      <div className="plugin-field" data-field={field.name}>
        <label className="checkbox">
          <input
            type="checkbox"
            name={field.name}
            checked={Boolean(value)}
            onChange={(event) => onChange(field.name, event.target.checked)}
          />
          {field.label}
        </label>
      </div>
    );
  }

  return (
    <div className="plugin-field" data-field={field.name}>
      <label>
        {field.label}
        {field.type === 'select' ? (
          <select name={field.name} value={String(value ?? '')} onChange={(event) => onChange(field.name, event.target.value)}>
            {(field.options || []).map((option) => (
              <option key={`${field.name}-${option.value}`} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={field.type || 'text'}
            name={field.name}
            value={String(value ?? '')}
            required={Boolean(field.required)}
            placeholder={field.placeholder || ''}
            onChange={(event) => onChange(field.name, event.target.value)}
          />
        )}
        {field.description ? <span className="plugin-field-hint">{field.description}</span> : null}
      </label>
    </div>
  );
}

function PluginPanelCard({ panel, running, onSubmit }) {
  const [values, setValues] = useState(() => {
    const initial = {};
    for (const field of panel.fields || []) {
      initial[field.name] = getInitialFieldValue(field);
    }
    return initial;
  });
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null); // { ok, message }
  const [dynamicOptions, setDynamicOptions] = useState({});

  useEffect(() => {
    const initial = {};
    for (const field of panel.fields || []) {
      initial[field.name] = getInitialFieldValue(field);
    }
    setValues(initial);
    setDynamicOptions({});

    if (!panel.preloadAction) return;
    const pluginAPI = typeof window !== 'undefined' && window.pluginHost;
    if (!pluginAPI) return;

    let cancelled = false;
    pluginAPI.runPluginAction(panel.pluginId, panel.preloadAction, {})
      .then((result) => {
        if (cancelled || !result) return;
        if (result.fieldOptions) {
          setDynamicOptions(result.fieldOptions);
        }
        if (result.fieldValues && typeof result.fieldValues === 'object') {
          setValues((prev) => {
            const next = { ...prev };
            for (const field of panel.fields || []) {
              if (!Object.prototype.hasOwnProperty.call(result.fieldValues, field.name)) continue;
              next[field.name] = toFieldValue(field, result.fieldValues[field.name]);
            }
            return next;
          });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [panel]);

  // 将动态加载的选项合并到字段定义（动态覆盖 schema 静态选项）
  const effectiveFields = (panel.fields || []).map((field) => {
    const overrideOptions = dynamicOptions[field.name];
    if (overrideOptions && overrideOptions.length > 0) {
      return { ...field, options: overrideOptions };
    }
    return field;
  });

  const visibleFields = effectiveFields.filter((field) => matchesShowWhen(field.showWhen, values));

  const handleSubmit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      const result = await onSubmit(panel, values);
      const ok = !result || result.ok !== false;
      const message = (result && result.message) || (ok ? '配置已应用' : '应用失败');
      setNotice({ ok, message });
      if (ok) setTimeout(() => setNotice(null), 3000);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel plugin-panel" data-plugin-id={panel.pluginId} data-panel-id={panel.id}>
      <div className="panel-title">
        <h2 className="panel-h2">{panel.title}</h2>
        <span className="note">{panel.note || panel.pluginName || ''}</span>
      </div>
      <div className="form plugin-form">
        {visibleFields.map((field) => (
          <PluginField
            key={`${panel.pluginId}-${panel.id}-${field.name}`}
            field={field}
            value={values[field.name]}
            onChange={(name, nextValue) => setValues((prev) => ({ ...prev, [name]: nextValue }))}
          />
        ))}
      </div>
      <div className="config-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm plugin-submit"
          disabled={Boolean(running || submitting)}
          onClick={handleSubmit}
        >
          {submitting ? '执行中…' : panel.submitLabel || '执行'}
        </button>
        {notice && (
          <span className={notice.ok ? 'plugin-notice plugin-notice-ok' : 'plugin-notice plugin-notice-err'}>
            {notice.ok ? '✓' : '✕'} {notice.message}
          </span>
        )}
      </div>
    </section>
  );
}

export default function PluginPanels({ panels, error, running, onSubmit }) {
  if (error) {
    return (
      <section className="panel">
        <div className="panel-title">
          <h2 className="panel-h2">插件加载失败</h2>
          <span className="note">请检查插件清单</span>
        </div>
        <div className="note">{error}</div>
      </section>
    );
  }

  return (
    <>
      {(panels || []).map((panel) => (
        <PluginPanelCard key={`${panel.pluginId}-${panel.id}`} panel={panel} running={running} onSubmit={onSubmit} />
      ))}
    </>
  );
}
