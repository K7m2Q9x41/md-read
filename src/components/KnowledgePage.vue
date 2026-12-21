<script lang="ts">
import { defineAsyncComponent, defineComponent, type PropType } from 'vue'
import { Alert, Checkbox, CollapsePanel as CollapseItem, Collapse } from 'ant-design-vue'
import type { KnowledgeBindings } from '../App.vue'
import AppIcon from './AppIcon.vue'
import ContentSkeleton from './ContentSkeleton.vue'
import Button from './AppButton.vue'
import AppDropdown from './AppDropdown.vue'
import ReasoningRange from './ReasoningRange.vue'
import KnowledgeComposer from './KnowledgeComposer.vue'
import Input from './AppInput.vue'
import SlidingTabs from './SlidingTabs.vue'
import EmptyState from './EmptyState.vue'

const KnowledgeBubble = defineAsyncComponent(() => import('./KnowledgeBubble'))

export default defineComponent({
  components: {
    AppIcon, ContentSkeleton, KnowledgeBubble, Button, Alert, AppDropdown, Checkbox,
    ReasoningRange, KnowledgeComposer, Input, CollapseItem, Collapse, SlidingTabs, EmptyState,
  },
  props: {
    bindings: { type: Object as PropType<KnowledgeBindings>, required: true },
  },
  setup(props) {
    return props.bindings
  },
})
</script>

<template>
  <section class="page knowledge-page" aria-labelledby="knowledge-title">
    <div class="knowledge-workspace">
      <section class="knowledge-ask" aria-label="询问知识库">
        <div class="knowledge-ask-heading"><div><span class="section-kicker">问一问</span><h2>{{ activeKnowledgeConversation?.title ?? '从本地资料里找答案' }}</h2><small class="knowledge-ai-status">{{ knowledgeUsesAi ? aiBusy ? '正在整理答案' : aiStatus === 'connected' ? 'AI 已连接' : 'AI 回答已启用' : '本地检索 · 文字提问在本机处理' }}</small></div><button class="text-button" type="button" :disabled="aiBusy || knowledgeImporting || !knowledgeLoaded" @click="createKnowledgeConversation()"><AppIcon name="plus" :size="13" />新对话</button></div>
        <div ref="knowledgeTranscriptRef" class="knowledge-transcript" aria-live="polite" aria-label="对话记录">
          <ContentSkeleton v-if="!knowledgeLoaded" label="正在读取对话内容" />
          <div v-else-if="!activeKnowledgeConversation" class="knowledge-transcript-empty"><AppIcon name="sparkle" :size="20" /><strong>{{ activeKnowledgeSources.length ? '资料已经准备好' : '从一段新对话开始' }}</strong><span>{{ activeKnowledgeSources.length ? `本次可检索 ${activeKnowledgeSources.length} 篇资料。点一个建议，或直接输入问题。` : '选择资料后提问，答案会保留引用，之后可以继续聊。' }}</span><button v-if="store.documents.length && !knowledgeDocuments.length" class="primary-button" type="button" :disabled="!knowledgeLoaded || knowledgeImporting" @click="addAllKnowledgeSources">一键收录 {{ store.documents.length }} 篇现有文档</button><button v-else-if="!store.documents.length" class="primary-button" type="button" :disabled="busyAction !== null" @click="attachKnowledgeFiles()">添加本地 Markdown</button></div>
          <div v-else-if="!activeKnowledgeMessages.length" class="knowledge-transcript-empty"><AppIcon name="sparkle" :size="20" /><strong>{{ activeKnowledgeSources.length ? '资料已经准备好' : '还缺少本次资料' }}</strong><span>{{ activeKnowledgeSources.length ? `本次可检索 ${activeKnowledgeSources.length} 篇资料。点一个建议，或直接输入问题。` : '在输入框下方的「本次资料」中选择文档。' }}</span></div>
          <article v-for="message in activeKnowledgeMessages" :key="message.id" class="knowledge-message" :class="`is-${message.role}`">
            <KnowledgeBubble
              :content="message.content"
              :placement="message.role === 'user' ? 'end' : 'start'"
              :class-names="{ content: 'knowledge-message-body' }"
              variant="outlined"
              shape="corner"
            >
              <template #header>
                <div class="knowledge-message-label">{{ message.role === 'user' ? '你' : '墨阅' }}<time>{{ new Date(message.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }}</time></div>
              </template>
              <template v-if="message.role === 'assistant' && message.citations.length" #content>
                <div v-for="(line, index) in knowledgeAnswerLines(message)" :key="index" class="knowledge-answer-line">
                  <span>{{ line.text }}</span><button v-for="citation in line.citations" :key="citation.index" class="knowledge-inline-citation" type="button" :title="displayTitle(citation.documentTitle)" :aria-label="`核对引用 ${citation.index}：${displayTitle(citation.documentTitle)}`" :aria-expanded="knowledgeCitationSelection?.messageId === message.id && knowledgeCitationSelection.index === citation.index" @click="revealKnowledgeCitation($event, message.id, citation.index)">{{ citation.index }}</button>
                </div>
              </template>
            </KnowledgeBubble>
            <small v-if="message.keywordFallback" class="knowledge-ask-hint">本轮使用关键词检索</small>
            <small v-if="message.toolsUsed?.length" class="knowledge-tools-used"><AppIcon name="plugin" :size="12" />已使用 {{ message.toolsUsed.join('、') }}</small>
            <button v-if="message.role === 'assistant'" class="text-button knowledge-copy-answer" type="button" @click="copyKnowledgeAnswer(message)"><AppIcon name="copy" :size="12" />复制回答与引用</button>
            <button v-if="message.role === 'assistant' && message.content" class="text-button knowledge-copy-answer" type="button" @click="saveKnowledgeAnswerAsNote(message)"><AppIcon name="note" :size="12" />存为笔记</button>
            <details v-if="message.citations.length" class="knowledge-citations">
              <summary class="knowledge-citations-summary">
                <span class="knowledge-citations-title"><AppIcon name="quote" :size="14" />引用原文</span>
                <small>{{ message.citations.length }} 条 · {{ new Set(message.citations.map(citation => citation.documentId)).size }} 篇资料</small>
                <span class="knowledge-citations-toggle" aria-hidden="true" />
                <AppIcon class="knowledge-citations-chevron" name="chevron-right" :size="12" aria-hidden="true" />
              </summary>
              <div class="knowledge-citations-list">
                <details v-for="citation in message.citations" :key="citation.index" class="knowledge-citation" :data-citation-index="citation.index">
                  <summary class="knowledge-citation-summary">
                    <span class="knowledge-citation-index">[{{ citation.index }}]</span>
                    <span class="knowledge-citation-text">
                      <strong>{{ displayTitle(citation.documentTitle) }}</strong>
                      <span class="knowledge-citation-preview">{{ citation.excerpt }}</span>
                    </span>
                    <AppIcon class="knowledge-citations-chevron" name="chevron-right" :size="12" />
                  </summary>
                  <div class="knowledge-citation-content">
                    <blockquote>{{ citation.excerpt }}</blockquote>
                    <small class="knowledge-citation-status">{{ citationStatusLabel(citation) }}</small>
                    <div class="knowledge-citation-actions">
                      <button class="text-button" type="button" @click="revealKnowledgeCitation($event, message.id, citation.index)">查看上下文</button>
                      <button class="text-button" type="button" :disabled="['removed', 'position-missing'].includes(citationState(citation, store.documents))" @click="openKnowledgeCitation(citation)"><AppIcon name="external" :size="12" />定位原文</button>
                      <button class="text-button" type="button" @click="copyKnowledgeCitation(citation)"><AppIcon name="copy" :size="12" />复制摘录</button>
                    </div>
                  </div>
                </details>
              </div>
            </details>
          </article>
          <ContentSkeleton v-if="aiBusy" class="knowledge-message is-assistant knowledge-answer-skeleton" :label="knowledgeUsesAi ? '正在检索本次资料并整理答案' : '正在本地检索资料'" layout="text" :rows="3" />
        </div>
        <div v-if="knowledgePromptSuggestions.length" class="knowledge-prompts" role="group" :aria-label="activeKnowledgeMessages.length ? '继续问' : '可以这样问'">
          <span>{{ activeKnowledgeMessages.length ? '继续问' : '可以这样问' }}</span>
          <Button v-for="prompt in knowledgePromptSuggestions" :key="prompt" size="small" :disabled="aiBusy || knowledgeRefreshing || knowledgeImporting || voiceActive || !!knowledgeQuestion.trim()" @click="useKnowledgePrompt(prompt)">{{ prompt }}</Button>
        </div>
        <Alert v-if="aiError" class="knowledge-ai-error" type="error" show-icon :message="aiError" />
        <Alert v-if="voiceError" class="knowledge-ai-error" type="error" show-icon :message="voiceError" />
        <div v-if="voiceActive" class="knowledge-voice-status">
          <strong role="status">{{ voiceStatusLabel }}</strong>
          <p v-if="voiceQuestion">{{ voiceQuestion }}</p>
          <p v-if="voiceAnswer">{{ voiceAnswer }}</p>
          <details v-if="voiceEvidence.length"><summary>本轮检索到 {{ voiceEvidence.length }} 条原文</summary><ul><li v-for="citation in voiceEvidence" :key="citation.index"><button type="button" class="text-button" :disabled="!citationRegionId(citation, store.documents)" @click="openKnowledgeCitation(citation)">{{ displayTitle(citation.documentTitle) }}</button></li></ul></details>
        </div>
        <KnowledgeComposer v-model="knowledgeQuestion" :disabled="!knowledgeLoaded || knowledgeRefreshing || knowledgeImporting || voiceActive" :busy="aiBusy" :has-sources="!!activeKnowledgeSources.length" :can-ask-without-sources="isKnowledgeCapabilityQuestion(knowledgeQuestion)" @submit="askKnowledge">
          <template v-if="knowledgeTurnTools.length" #tools>
            <div class="knowledge-turn-tools" role="group" aria-label="下条提问的插件">
              <span>下条提问</span>
              <button v-for="tool in knowledgeTurnTools" :key="tool.id" type="button" :disabled="aiBusy" :aria-label="`移除${tool.name}`" @click="toggleKnowledgeTurnTool(tool.id)">{{ tool.name }}<AppIcon name="close" :size="10" /></button>
            </div>
          </template>
          <template #sources>
            <div class="knowledge-source-controls">
              <AppDropdown panel-class="knowledge-add-menu" position="tl" popup-container=".app-shell" focus-on-open>
                <template #default="{ open }">
                  <button class="knowledge-add-trigger" type="button" :aria-label="knowledgeImporting ? '正在添加文件' : '添加内容'" :title="knowledgeImporting ? '正在添加文件' : '添加内容'" aria-haspopup="dialog" :aria-expanded="open" :disabled="!knowledgeLoaded || aiBusy || voiceActive || knowledgeRefreshing || busyAction !== null">
                    <AppIcon :name="knowledgeImporting ? 'sync' : 'plus'" :size="17" />
                  </button>
                </template>
                <template #menu>
                  <section class="knowledge-add-actions" role="dialog" aria-label="添加内容">
                    <button type="button" @click="attachKnowledgeFiles()"><AppIcon name="folder-open" :size="16" /><span>添加本地 Markdown</span></button>
                    <button type="button" @click="openKnowledgeSourcePicker"><AppIcon name="library" :size="16" /><span>选择已有资料</span><AppIcon name="chevron-right" :size="11" /></button>
                    <div class="knowledge-add-section" role="group" aria-label="插件">
                      <div class="knowledge-add-section-heading">插件 <small>{{ knowledgeUsesAi ? '问答工具仅用于下条提问' : '问答工具需开启 AI 回答' }}</small></div>
                      <button v-if="isTauriRuntime()" type="button" @click="attachKnowledgeFiles('office')">
                        <AppIcon name="note" :size="16" /><span>导入 Word / EPUB<small>转换为 Markdown 并加入本次资料</small></span>
                      </button>
                      <button v-for="tool in knowledgeComposerTools" :key="tool.id" type="button" :disabled="!knowledgeUsesAi || aiBusy || toolSettings.enabled[tool.id]" :aria-pressed="toolSettings.enabled[tool.id] || knowledgeTurnToolIds.includes(tool.id)" data-submenu-trigger="true" @click="toggleKnowledgeTurnTool(tool.id)">
                        <AppIcon :name="tool.id === 'web_search' ? 'search' : 'file'" :size="16" />
                        <span>{{ tool.name }}<small>{{ tool.id === 'web_search' ? '查找公开网页作为参考' : '读取本次资料中的文档正文' }}</small></span>
                        <small v-if="toolSettings.enabled[tool.id]">默认开启</small>
                        <AppIcon v-else-if="knowledgeTurnToolIds.includes(tool.id)" name="check" :size="14" />
                      </button>
                    </div>
                  </section>
                </template>
              </AppDropdown>
              <AppDropdown ref="knowledgeSourceDropdown" panel-class="knowledge-source-menu" position="tl" popup-container=".app-shell" focus-on-open initial-focus=".knowledge-scope-search" @visible-change="open => { if (!open) knowledgeScopeQuery = '' }">
                <template #default="{ open }">
                  <button class="knowledge-source-trigger" type="button" aria-haspopup="dialog" :aria-expanded="open" :disabled="!knowledgeLoaded || aiBusy || voiceActive || knowledgeRefreshing || knowledgeImporting">
                    <span>本次资料</span><small>{{ activeKnowledgeSources.length }} 篇</small><AppIcon name="chevron-up" :size="9" />
                  </button>
                </template>
                <template #menu>
                  <section role="dialog" aria-label="选择本次资料" class="knowledge-scope-body">
                    <strong class="knowledge-source-menu-title">选择本次资料 <small>已选 {{ activeKnowledgeSources.length }} 篇可用</small></strong>
                    <div v-if="missingKnowledgeSourceCount" class="knowledge-source-warning">
                      <span>{{ missingKnowledgeSourceCount }} 篇来源已不可用，历史引用仍保留。</span>
                      <button class="text-button" type="button" data-submenu-trigger="true" :disabled="aiBusy || !knowledgeLoaded" @click="removeUnavailableKnowledgeSources">移除失效来源</button>
                    </div>
                    <template v-if="store.documents.length">
                      <input v-model="knowledgeScopeQuery" class="knowledge-scope-search" type="search" aria-label="筛选资料" placeholder="按文件名或路径筛选…" />
                      <div class="knowledge-scope-list">
                        <Checkbox v-for="document in knowledgeScopeDocuments" :key="document.id" :title="document.path" :checked="(activeKnowledgeConversation?.sourceIds ?? knowledgeDocumentIds).includes(document.id)" :disabled="aiBusy || !knowledgeLoaded" @change="toggleConversationSource(document.id)">
                          <span class="knowledge-scope-document"><strong>{{ displayTitle(document.title) }}</strong><small v-if="directoryOf(document.path)">{{ directoryOf(document.path) }}</small></span>
                        </Checkbox>
                        <p v-if="!knowledgeScopeDocuments.length" class="knowledge-scope-empty">没有匹配的资料</p>
                      </div>
                      <button v-if="!knowledgeScopeQuery.trim() && store.documents.length > selectedKnowledgeSources.length" class="text-button knowledge-scope-all" type="button" data-submenu-trigger="true" :disabled="aiBusy || !knowledgeLoaded" @click="addAllKnowledgeSources">一键收录现有文档</button>
                    </template>
                    <button v-else class="text-button" type="button" @click="attachKnowledgeFiles()">添加本地 Markdown</button>
                    <div v-if="isTauriRuntime() && selectedKnowledgeSources.length" class="knowledge-source-tools">
                      <small v-if="localSemanticSearch" role="status">语义索引 {{ knowledgeIndexCount }}/{{ activeKnowledgeSources.length }} 篇{{ knowledgeIndexError ? ` · ${knowledgeIndexError}` : knowledgeIndexing ? ' · 正在建立' : '' }} · 全部可用资料支持关键词检索</small>
                      <small v-if="knowledgeRefreshSummary" role="status">{{ knowledgeRefreshSummary }}</small>
                      <button class="text-button" type="button" data-submenu-trigger="true" :disabled="aiBusy || knowledgeRefreshing" @click="refreshKnowledgeSources">{{ knowledgeRefreshing ? '正在刷新资料…' : '刷新资料' }}</button>
                    </div>
                  </section>
                </template>
              </AppDropdown>
            </div>
          </template>
          <template #mode>
            <AppDropdown panel-class="knowledge-model-menu" position="tr" popup-container=".app-shell" focus-on-open @visible-change="openKnowledgeModelOptions">
              <template #default="{ open }">
                <button class="knowledge-model-trigger" type="button" :aria-label="`回答方式：${knowledgeUsesAi ? 'AI 回答' : '本地检索'}`" aria-haspopup="dialog" :aria-expanded="open" :disabled="aiBusy || voiceActive">
                  <span>{{ knowledgeUsesAi ? aiSettings.model.trim() || 'AI 回答' : '本地检索' }}</span><small v-if="knowledgeUsesAi && knowledgeReasoning !== undefined">{{ typeof knowledgeReasoning === 'boolean' ? (knowledgeReasoning ? '思考开' : '思考关') : reasoningLabel(knowledgeReasoning) }}</small><AppIcon name="chevron-down" :size="11" />
                </button>
              </template>
              <template #menu>
                <section role="dialog" aria-label="回答方式与模型" class="knowledge-model-panel">
                  <div v-if="knowledgeModelEditing" ref="knowledgeModelEditorRef" class="knowledge-model-editor" tabindex="-1" @keydown.esc.stop.prevent="closeKnowledgeModelEditor">
                    <button class="knowledge-model-back" type="button" data-submenu-trigger="true" @click="closeKnowledgeModelEditor"><AppIcon name="chevron-left" :size="12" />选择模型</button>
                    <div v-if="knowledgeModels.length" class="knowledge-model-list" role="group" aria-label="可用回答模型">
                      <button v-for="model in knowledgeModels" :key="model" type="button" data-submenu-trigger="true" :aria-current="model === aiSettings.model.trim() ? 'true' : undefined" :title="model" @click="applyKnowledgeModel(model)">{{ model }}</button>
                    </div>
                    <p v-else role="status">{{ aiModelsBusy ? '正在读取模型列表…' : '没有可选模型，可手动输入名称。' }}</p>
                    <div class="knowledge-model-edit">
                      <input v-model="knowledgeModelDraft" aria-label="手动输入回答模型" placeholder="输入模型名称" autocomplete="off" spellcheck="false" @keydown.enter.stop.prevent="applyKnowledgeModel()" />
                      <button class="knowledge-model-apply" type="button" data-submenu-trigger="true" :disabled="!knowledgeModelDraft.trim() || knowledgeModelDraft.trim() === aiSettings.model" @click="applyKnowledgeModel()">应用</button>
                    </div>
                  </div>
                  <fieldset v-else-if="aiSettings.enabled" class="knowledge-answer-options" aria-label="回答方式">
                    <label><input v-model="knowledgeAnswerMode" type="radio" name="knowledge-answer-mode" value="local" /><AppIcon name="search" :size="16" /><span>本地检索<small>只查看匹配的原文</small></span><AppIcon name="check" :size="14" /></label>
                    <label><input v-model="knowledgeAnswerMode" type="radio" name="knowledge-answer-mode" value="ai" /><AppIcon name="sparkle" :size="16" /><span>AI 回答<small>结合资料生成回答</small></span><AppIcon name="check" :size="14" /></label>
                  </fieldset>
                  <p v-if="!aiSettings.enabled">在本机查找并展示相关摘录。</p>
                  <button v-if="!aiSettings.enabled" class="text-button knowledge-configure-ai" type="button" @click="settingsTab = 'reading'; view = 'settings'">配置 AI 回答</button>
                  <template v-else-if="knowledgeUsesAi && !knowledgeModelEditing">
                    <div class="knowledge-model-selection">
                      <button ref="knowledgeModelNameRef" class="knowledge-model-name" type="button" data-submenu-trigger="true" :aria-label="`切换回答模型，当前 ${aiSettings.model.trim() || '未选择'}`" @click="editKnowledgeModel">
                        <span class="knowledge-model-meta">模型<small>{{ aiSettings.provider === 'ollama' ? '本地 Ollama' : 'OpenAI 兼容接口' }}</small></span>
                        <span class="knowledge-model-value" :title="aiSettings.model.trim()">{{ aiSettings.model.trim() || '选择模型' }}</span><span class="knowledge-model-change"><AppIcon name="chevron-right" :size="12" /></span>
                      </button>
                    </div>
                    <div v-if="knowledgeReasoningLevels.length" class="knowledge-reasoning-slider">
                      <ReasoningRange ref="knowledgeReasoningRangeRef" v-model="knowledgeReasoningIndex" :labels="knowledgeReasoningOptions.map(reasoningLabel)" v-slot="{ label }">
                        <div class="knowledge-reasoning-header">
                          <label for="knowledge-reasoning-range">{{ typeof knowledgeReasoningLevels[0] === 'boolean' ? '模型思考' : '推理强度' }}<strong>{{ label }}</strong></label>
                          <button class="knowledge-reasoning-reset" type="button" aria-label="恢复自动推理" data-submenu-trigger="true" v-show="knowledgeReasoning !== undefined" @click="resetKnowledgeReasoning"><AppIcon name="sync" :size="12" />恢复自动</button>
                        </div>
                      </ReasoningRange>
                      <div class="knowledge-reasoning-ticks"><button v-for="(level, index) in knowledgeReasoningOptions" :key="String(level)" type="button" tabindex="-1" :aria-pressed="index === knowledgeReasoningIndex" :style="{ insetInlineStart: `${100 * index / knowledgeReasoningLevels.length}%` }" data-submenu-trigger="true" @click="knowledgeReasoningIndex = index">{{ reasoningLabel(level) }}</button></div>
                      <p v-if="aiSettings.provider === 'openai-compatible'">可用档位取决于当前模型。</p>
                    </div>
                    <p v-else>{{ ollamaThinkingStatus === 'loading' ? '正在读取模型能力…' : ollamaThinkingStatus === 'failed' ? '暂时无法读取推理选项，使用模型默认设置。' : '此模型未提供可调整的推理选项。' }}</p>
                  </template>
                </section>
              </template>
            </AppDropdown>
          </template>
          <template #voice>
            <button v-if="voiceActive" class="knowledge-voice-button" type="button" :aria-pressed="voiceMuted" :aria-label="voiceMuted ? '取消静音' : '静音麦克风'" :title="voiceMuted ? '取消静音' : '静音麦克风'" :disabled="voiceState === 'connecting'" @click="toggleVoiceMute"><AppIcon name="microphone" :size="16" /></button>
            <button class="knowledge-voice-button" type="button" :class="{ 'is-in-call': voiceActive }" :aria-label="voiceActive ? '结束实时语音' : '开始实时语音'" :title="voiceActive ? '结束实时语音' : '开始实时语音'" :disabled="aiBusy || !knowledgeLoaded || knowledgeRefreshing || knowledgeImporting" @click="toggleKnowledgeVoice"><AppIcon :name="voiceActive ? 'close' : 'voice-call'" :size="16" /></button>
          </template>
        </KnowledgeComposer>
        <p v-if="knowledgeUsesAi" class="knowledge-composer-disclosure">问题、最近两轮对话及命中的原文片段会发送到所配置的 AI 服务。<span v-if="knowledgeTurnToolIds.includes('web_search') || toolSettings.enabled.web_search"> 联网检索会把关键词发送给 DuckDuckGo。</span><span v-if="knowledgeTurnToolIds.includes('read_file') || toolSettings.enabled.read_file"> 读取的文档正文也可能发送给所配置的 AI 服务。</span></p>
      </section>
      <aside v-if="knowledgeCitationPreview" class="knowledge-history knowledge-citation-panel" aria-labelledby="knowledge-citation-preview-title" @keydown.esc.stop="closeKnowledgeCitation">
        <div class="knowledge-history-heading knowledge-citation-panel-heading">
          <div>
            <span class="section-kicker">引用 [{{ knowledgeCitationPreview.citation.index }}]</span>
            <h2 id="knowledge-citation-preview-title">{{ displayTitle(knowledgeCitationPreview.citation.documentTitle) }}</h2>
            <small v-if="knowledgeCitationPreview.chapter" class="citation-chapter">{{ knowledgeCitationPreview.chapter }}</small>
          </div>
          <button ref="knowledgeCitationCloseRef" class="icon-button" type="button" aria-label="关闭原文预览" title="关闭原文预览" @click="closeKnowledgeCitation"><AppIcon name="close" :size="15" /></button>
        </div>
        <div :key="`${knowledgeCitationSelection?.messageId}:${knowledgeCitationPreview.citation.index}`" ref="knowledgeCitationBodyRef" class="knowledge-citation-panel-body" tabindex="0" aria-label="摘录及上下文">
          <p v-if="knowledgeCitationPreview.state !== 'current'" class="knowledge-preview-warning">{{ citationStatusLabel(knowledgeCitationPreview.citation) }}</p>
          <p v-if="knowledgeCitationPreview.before">{{ knowledgeCitationPreview.before }}</p>
          <blockquote><mark>{{ knowledgeCitationPreview.citation.excerpt }}</mark></blockquote>
          <p v-if="knowledgeCitationPreview.after">{{ knowledgeCitationPreview.after }}</p>
        </div>
        <div class="knowledge-citation-panel-actions">
          <button class="text-button" type="button" :disabled="['removed', 'position-missing'].includes(knowledgeCitationPreview.state)" @click="openKnowledgeCitation(knowledgeCitationPreview.citation)"><AppIcon name="external" :size="13" />定位原文</button>
          <button class="text-button" type="button" @click="copyKnowledgeCitation(knowledgeCitationPreview.citation)"><AppIcon name="copy" :size="13" />复制摘录</button>
        </div>
      </aside>
      <aside v-else class="knowledge-history" aria-label="最近对话与当前资料">
        <div class="knowledge-history-heading"><div><span class="section-kicker">回到这里</span><h2>最近对话</h2></div><button class="icon-button" type="button" aria-label="新建对话" title="新建对话" :disabled="aiBusy || knowledgeImporting || !knowledgeLoaded" @click="createKnowledgeConversation()"><AppIcon name="plus" :size="15" /></button></div>
        <p class="knowledge-activity"><AppIcon name="sparkle" :size="13" />近 7 天 {{ knowledgeActivitySummary.activeDays }} 天提问 · {{ knowledgeActivitySummary.answers }} 次 AI 回答</p>
        <Input v-model="knowledgeHistoryQuery" allow-clear  class="knowledge-history-search" aria-label="搜索历史对话" placeholder="搜索标题或对话内容…" />
        <ContentSkeleton v-if="!knowledgeLoaded" label="正在读取最近对话" :rows="3" />
        <div v-else-if="sortedKnowledgeConversations.length" class="knowledge-history-list"><article v-for="conversation in sortedKnowledgeConversations" :key="conversation.id" class="knowledge-history-item" :class="{ active: conversation.id === activeKnowledgeConversationId }"><button class="knowledge-history-select" type="button" :disabled="aiBusy || knowledgeImporting" @click="selectKnowledgeConversation(conversation.id)"><strong>{{ conversation.title }}</strong><small>{{ conversation.messages.filter(message => message.role === 'user').length }} 个问题 · {{ conversation.sourceIds.length }} 个知识源</small><time>{{ new Date(conversation.updatedAt).toLocaleDateString('zh-CN') }}</time></button><button class="knowledge-history-delete" type="button" :disabled="aiBusy" :aria-label="`删除对话：${conversation.title}`" title="删除对话" @click="deleteKnowledgeConversationById(conversation.id)"><AppIcon name="trash" :size="13" /></button></article></div>
        <p v-else class="knowledge-history-empty">{{ knowledgeHistoryQuery.trim() ? '没有找到匹配的对话，试试其他关键词。' : '提问后，对话会保存在这里，方便下次接着聊。' }}</p>
        <section class="knowledge-source-preview" aria-label="本次资料">
          <div class="knowledge-source-preview-heading"><div><span class="section-kicker">本次资料</span><strong>{{ activeKnowledgeSources.length }} 篇可检索</strong></div><button class="text-button" type="button" @click="openKnowledgeManager">管理全部 {{ store.documents.length }} 篇</button></div>
          <p v-if="missingKnowledgeSourceCount" class="knowledge-preview-warning">另有 {{ missingKnowledgeSourceCount }} 篇来源已不可用，历史引用仍保留。</p>
          <ContentSkeleton v-if="!knowledgeLoaded" label="正在读取对话资料" layout="compact" :rows="2" />
          <div v-else-if="activeKnowledgeSources.length" class="knowledge-source-preview-list">
            <div v-for="document in activeKnowledgeSources.slice(0, 4)" :key="document.id" class="knowledge-source-preview-row"><AppIcon name="file" :size="13" /><span :title="displayTitle(document.title)">{{ displayTitle(document.title) }}</span></div>
            <Collapse v-if="activeKnowledgeSources.length > 4" class="knowledge-source-overflow"><CollapseItem key="content"><template #header>查看其余 {{ activeKnowledgeSources.length - 4 }} 篇</template><div v-for="document in activeKnowledgeSources.slice(4)" :key="document.id" class="knowledge-source-preview-row"><AppIcon name="file" :size="13" /><span :title="displayTitle(document.title)">{{ displayTitle(document.title) }}</span></div></CollapseItem></Collapse>
          </div>
          <div v-else class="knowledge-source-preview-empty"><p>{{ store.documents.length ? '在输入框下方的「本次资料」中选择文档。' : '先导入 Markdown 文档，再加入知识库。' }}</p><button v-if="!store.documents.length" class="text-button" type="button" @click="openLibrary('all')">导入 Markdown</button></div>
        </section>
      </aside>
    </div>
    <dialog ref="knowledgeManagerDialogRef" class="knowledge-manager-dialog" aria-labelledby="knowledge-manager-title" @click.self="closeKnowledgeManager" @close="selectedKnowledgeSourceIds = []">
      <header class="knowledge-manager-header">
        <div><span class="section-kicker">管理资料库</span><h2 id="knowledge-manager-title">知识源</h2><p>{{ store.documents.length }} 篇本地文档 · 默认收录 {{ knowledgeDocuments.length }} 篇</p></div>
        <button class="icon-button" type="button" aria-label="关闭知识源管理" @click="closeKnowledgeManager"><AppIcon name="close" :size="16" /></button>
      </header>
      <div class="knowledge-manager-toolbar">
        <SlidingTabs label="筛选知识源" :selected="knowledgeSourceFilter" @select="knowledgeSourceFilter = $event"
          :items="[{ value: 'all', label: '全部文档' }, { value: 'included', label: '已收录', count: knowledgeDocuments.length }] as const" />
        <Input v-model="knowledgeQuery" class="library-search" allow-clear placeholder="搜索文档名称或路径…" :input-attrs="{ 'aria-label': '搜索知识源' }"><template #prefix><AppIcon name="search" :size="14" /></template></Input>
      </div>
      <div class="knowledge-manager-bulk"><p>勾选已收录资料后可批量移出；单篇对话的资料范围不会改变。</p><button class="text-button" type="button" :disabled="!knowledgeDocuments.length" @click="selectAllIncludedKnowledgeSources">全选已收录</button></div>
      <section class="knowledge-manager-list" aria-label="知识源列表">
        <EmptyState v-if="!store.documents.length" class="knowledge-manager-empty" icon="sparkle" :icon-size="22"
          title="还没有可加入的文档" description="先导入 Markdown 文档，再把它加入知识库。">
          <button class="primary-button" type="button" @click="closeKnowledgeManager(); openLibrary('all')">导入文档</button>
        </EmptyState>
        <EmptyState v-else-if="!filteredKnowledgeDocuments.length" class="knowledge-manager-empty" icon="search" :icon-size="22"
          :title="knowledgeSourceFilter === 'included' ? '还没有已收录的文档' : '没有找到匹配的文档'"
          :description="knowledgeSourceFilter === 'included' ? '切换到全部文档，选择要加入的资料。' : '试试搜索其他名称或路径。'">
          <button v-if="knowledgeSourceFilter === 'included'" class="ghost-button" type="button" @click="knowledgeSourceFilter = 'all'">显示全部文档</button>
        </EmptyState>
        <div v-else class="knowledge-manager-rows"><article v-for="document in filteredKnowledgeDocuments" :key="document.id" class="knowledge-manager-row"><div class="knowledge-manager-select"><Checkbox :checked="selectedKnowledgeSourceIds.includes(document.id)" :disabled="!knowledgeDocumentIds.includes(document.id)" :aria-label="`选择移出：${displayTitle(document.title)}`" @change="toggleKnowledgeSourceSelection(document.id)" /><span class="knowledge-icon"><AppIcon :name="knowledgeDocumentIds.includes(document.id) ? 'check' : 'file'" :size="15" /></span><span class="knowledge-copy"><strong>{{ displayTitle(document.title) }}</strong><small :title="document.path">{{ document.path }} · {{ document.wordCount }} 字</small></span></div><span class="knowledge-manager-status" :class="{ included: knowledgeDocumentIds.includes(document.id) }">{{ knowledgeDocumentIds.includes(document.id) ? '已收录' : '未收录' }}</span><button class="ghost-button" type="button" @click="toggleKnowledgeDocument(document.id)">{{ knowledgeDocumentIds.includes(document.id) ? '移出' : '加入' }}</button><button class="text-button" type="button" @click="closeKnowledgeManager(); chooseDocument(document.id)">打开 <AppIcon name="external" :size="12" /></button></article></div>
      </section>
      <footer class="knowledge-manager-footer"><p>移出仅影响默认知识库，不删除本地文档；已有对话的资料范围保持不变。</p><div class="knowledge-manager-actions"><span>已选 {{ selectedKnowledgeSourceCount }} 篇</span><button class="ghost-button" type="button" :disabled="!selectedKnowledgeSourceCount" @click="removeSelectedKnowledgeSources">移出所选</button><button class="danger-button" type="button" :disabled="!knowledgeDocumentIds.length" @click="removeAllKnowledgeSources">全部移出 {{ knowledgeDocumentIds.length }}</button><button class="primary-button" type="button" @click="closeKnowledgeManager">完成</button></div></footer>
    </dialog>
  </section>
</template>

<style scoped>
.knowledge-answer-skeleton { width: min(28rem, 88%); }
</style>
