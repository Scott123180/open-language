import type { CSSProperties } from 'react'
import LlmProviderFields from './LlmProviderFields'
import PracticeFields from './PracticeFields'
import ReviewSwitch from './ReviewSwitch'
import SettingsSaveBar from './SettingsSaveBar'
import SuggestionCountField from './SuggestionCountField'
import ThemeField from './ThemeField'
import { useLlmProviders } from './useLlmProviders'
import type { SettingsForm as SettingsFormState } from './useSettingsForm'
import WhisperModelField from './WhisperModelField'

const formStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '20px',
  width: '100%',
  maxWidth: '480px',
}

/** Every setting, saved together. */
export default function SettingsForm({ form }: { form: SettingsFormState }) {
  return (
    <form onSubmit={(e) => e.preventDefault()} style={formStyle}>
      <LlmProviderFields providers={useLlmProviders()} value={form.llm} onChange={form.setLlm} />
      <WhisperModelField value={form.whisperModel} onChange={form.setWhisperModel} />
      <ReviewSwitch isOn={form.isReviewOn} onChange={form.setIsReviewOn} />
      <PracticeFields form={form} />
      <ThemeField />
      <SuggestionCountField value={form.suggestionCount} onChange={form.setSuggestionCount} />
      <SettingsSaveBar
        isSaving={form.isSaving}
        successMessage={form.successMessage}
        errorMessage={form.errorMessage}
        onSave={form.save}
      />
    </form>
  )
}
