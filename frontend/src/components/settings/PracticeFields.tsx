import ConversationLevelSection from './ConversationLevelSection'
import CorrectionModeFieldset from './CorrectionModeFieldset'
import PracticeLanguageFieldset from './PracticeLanguageFieldset'
import TtsVoiceField from './TtsVoiceField'
import type { SettingsForm } from './useSettingsForm'

/** What the learner practises: the language and its voice, the level, and corrections. */
export default function PracticeFields({ form }: { form: SettingsForm }) {
  return (
    <>
      <LanguageFields form={form} />
      <ConversationLevelSection
        value={form.conversationLevel}
        onChange={form.setConversationLevel}
      />
      <CorrectionModeFieldset value={form.correctionMode} onChange={form.setCorrectionMode} />
    </>
  )
}

function LanguageFields({ form }: { form: SettingsForm }) {
  return (
    <>
      {form.practiceLanguages.length > 0 && (
        <PracticeLanguageFieldset
          languages={form.practiceLanguages}
          value={form.practiceLanguage}
          onChange={form.setPracticeLanguage}
        />
      )}
      <TtsVoiceField
        value={form.ttsVoice}
        voices={form.voicesForLanguage}
        onChange={form.setTtsVoice}
      />
    </>
  )
}
