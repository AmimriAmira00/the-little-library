import { useEffect, useState } from 'react';
import { assistantApi } from '../../services/assistantApi';
import type { AiProviderId, AiProvidersResponse, PersonalPreferences } from '../../types/ai';

export interface AiProviderSettingsProps {
  preferences: PersonalPreferences | null;
  onChanged: (preferences: PersonalPreferences) => void;
  compact?: boolean;
}

/** Non-secret provider/model selection; API keys stay in server environment variables. */
export function AiProviderSettings({ preferences, onChanged, compact = false }: AiProviderSettingsProps) {
  const [descriptors, setDescriptors] = useState<AiProvidersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    assistantApi
      .providers()
      .then((data) => {
        if (!cancelled) setDescriptors(data);
      })
      .catch(() => {
        if (!cancelled) setError('Provider settings are unavailable right now.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedProvider = preferences?.ai_provider ?? descriptors?.selected_provider ?? 'builtin';
  const provider = descriptors?.providers.find((item) => item.id === selectedProvider);
  const selectedModel = preferences?.ai_model ?? descriptors?.selected_model ?? 'builtin-v1';

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await assistantApi.savePersonalPreferences(patch);
      onChanged(updated);
      const fresh = await assistantApi.providers();
      setDescriptors(fresh);
    } catch {
      setError('Could not save the assistant settings. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`ai-settings${compact ? ' ai-settings--compact' : ''}`} aria-label="Librarian AI provider">
      <h3 className="catalogue-card__subheading">Optional AI assistant</h3>
      <p className="ai-settings__note">
        Basic book management always works offline. An external model only interprets your wording; it never edits or
        deletes records. API keys are configured in the server environment, not in this interface.
      </p>
      {descriptors && (
        <div className="progress-panel__grid">
          <div className="field">
            <label className="field__label" htmlFor="ai-provider">
              Provider
            </label>
            <select
              id="ai-provider"
              className="field__control"
              value={selectedProvider}
              disabled={saving}
              onChange={(event) => {
                const next = event.target.value as AiProviderId;
                const nextProvider = descriptors.providers.find((item) => item.id === next);
                void save({ ai_provider: next, ai_model: nextProvider?.models[0] ?? 'builtin-v1', ai_enabled: next === 'builtin' ? false : preferences?.ai_enabled });
              }}
            >
              {descriptors.providers.map((item) => (
                <option key={item.id} value={item.id} disabled={!item.configured && item.id !== 'builtin'}>
                  {item.label}
                  {!item.configured ? ' (API key not configured)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="ai-model">
              Model
            </label>
            <select
              id="ai-model"
              className="field__control"
              value={selectedModel}
              disabled={saving || !provider || provider.models.length === 0}
              onChange={(event) => void save({ ai_model: event.target.value })}
            >
              {(provider?.models ?? ['builtin-v1']).map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <label className="ai-settings__toggle">
        <input
          type="checkbox"
          checked={Boolean(preferences?.ai_enabled && descriptors?.ai_enabled)}
          disabled={saving || !descriptors?.ai_enabled || selectedProvider === 'builtin'}
          onChange={(event) => void save({ ai_enabled: event.target.checked })}
        />
        <span>Use AI interpretation for librarian requests</span>
      </label>
      {error && <p className="form-alert" role="alert">{error}</p>}
    </section>
  );
}
