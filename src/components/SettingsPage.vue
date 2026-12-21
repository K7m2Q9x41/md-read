<script lang="ts">
import { defineAsyncComponent, defineComponent, type PropType } from 'vue'
import { SelectOption as Option, InputPassword, Checkbox, Alert, InputNumber, Switch } from 'ant-design-vue'
import type { SettingsBindings } from '../App.vue'
import SlidingTabs from './SlidingTabs.vue'
import Select from './AppSelect.vue'
import Input from './AppInput.vue'
import Button from './AppButton.vue'
import AppIcon from './AppIcon.vue'
import FontPicker from './FontPicker.vue'

const StorageSettings = defineAsyncComponent(() => import('./StorageSettings.vue'))
const Slider = defineAsyncComponent(() => import('ant-design-vue/es/slider'))

export default defineComponent({
  components: {
    SlidingTabs, StorageSettings, Option, Select, Input, Button, InputPassword, Checkbox, AppIcon,
    Alert, FontPicker, Slider, InputNumber, Switch,
  },
  props: {
    bindings: { type: Object as PropType<SettingsBindings>, required: true },
  },
  setup(props) {
    return props.bindings
  },
})
</script>

<template>
  <section class="page settings-page">
    <div class="page-heading">
      <div><p class="section-kicker">偏好设置</p><h1>把阅读，调成<br /><em>自己的样子。</em></h1></div>
      <span class="settings-save-note">阅读偏好会自动保存</span>
    </div>
    <SlidingTabs class="settings-categories" label="设置分类" :selected="settingsTab"
      :items="settingsCategories" @select="selectSettingsCategory" />
    <div class="settings-grid">
  <StorageSettings v-if="settingsTab === 'storage'" :clear-index="clearKnowledgeIndex" />
  <div v-show="settingsTab === 'reading'" class="settings-card ai-settings-card"><span class="section-kicker">AI 能力</span><h2>连接 AI 服务</h2><p class="muted-copy">支持本地 Ollama，也支持 OpenAI-compatible 接口。API Key 只保留在当前会话，不写入本地配置。</p><div class="setting-input"><span>服务类型</span><Select v-model:value="aiSettings.provider" label="服务类型"><Option value="ollama">Ollama（本地）</Option><Option value="openai-compatible">OpenAI-compatible</Option></Select></div><label class="setting-input">服务地址<Input v-model="aiSettings.baseUrl" spellcheck="false" @keydown.enter="submitOnEnter($event, saveAiSettings)" placeholder="http://127.0.0.1:11434" /></label><div v-if="aiSettings.provider === 'ollama'" class="setting-input"><span>模型名称</span><div class="ai-model-picker"><Select v-model:value="aiSettings.model" :options="ollamaChatOptions.map(model => ({ value: model, label: model }))" show-search option-filter-prop="label" :loading="aiModelsBusy" popup-class-name="ai-model-dropdown" label="Ollama 模型" @dropdown-visible-change="$event && loadOllamaModels(false)" /><Button class="ghost-button" type="secondary" :disabled="aiModelsBusy" @click="refreshOllamaModels()">{{ aiModelsBusy ? '读取中…' : '读取模型' }}</Button></div></div><label v-else class="setting-input">模型名称<Input v-model="aiSettings.model" spellcheck="false" @keydown.enter="submitOnEnter($event, saveAiSettings)" placeholder="模型名称" /></label><label v-if="aiSettings.provider === 'openai-compatible'" class="setting-input">API Key（可选）<InputPassword v-model:value="aiSettings.apiKey" autocomplete="off" @keydown.enter="submitOnEnter($event, saveAiSettings)" placeholder="仅当前会话使用" /></label><Checkbox class="setting-check" v-model:checked="aiSettings.enabled">在知识库问答中启用 AI 生成</Checkbox>
    <div v-if="aiSettings.provider === 'ollama'" class="knowledge-model-settings">
      <p class="muted-copy">默认问答模型 <code>{{ DEFAULT_OLLAMA_CHAT_MODEL }}</code> · {{ ollamaModelsLoaded ? (ollamaModels.includes(DEFAULT_OLLAMA_CHAT_MODEL) ? '已安装' : '未安装') : '未检测' }}</p>
      <template v-if="!ollamaModels.includes(DEFAULT_OLLAMA_CHAT_MODEL)">
        <div class="ai-settings-actions"><Button class="ghost-button" type="secondary" @click="copyKnowledgeModelCommand(DEFAULT_OLLAMA_CHAT_MODEL)">复制问答模型安装命令</Button></div>
        <p class="muted-copy"><code>ollama pull {{ DEFAULT_OLLAMA_CHAT_MODEL }}</code></p>
      </template>
    </div>
    <div v-if="isTauriRuntime()" class="knowledge-model-settings">
      <Checkbox class="setting-check" v-model:checked="aiSettings.semanticSearch">本地语义检索</Checkbox>
      <p class="muted-copy">默认语义检索模型 <code>{{ KNOWLEDGE_EMBEDDING_MODEL }}</code> · {{ knowledgeIndexError.includes(`缺少 ${KNOWLEDGE_EMBEDDING_MODEL}`) ? '未安装' : knowledgeModelTested ? '已安装' : knowledgeIndexError ? '不可用' : '未检测' }}</p>
      <p class="muted-copy">索引使用本机 Ollama（127.0.0.1:11434）。</p>
      <div class="ai-settings-actions">
        <Button class="ghost-button" type="secondary" @click="copyKnowledgeModelCommand(KNOWLEDGE_EMBEDDING_MODEL)">复制语义模型安装命令</Button>
        <Button class="ghost-button" type="secondary" :disabled="knowledgeTestingModel" @click="testKnowledgeModel">{{ knowledgeTestingModel ? '检测中…' : '检测本地模型' }}</Button>
      </div>
      <p class="muted-copy"><code>ollama pull {{ KNOWLEDGE_EMBEDDING_MODEL }}</code></p>
      <p v-if="knowledgeIndexError" class="ai-status-error" role="status">{{ knowledgeIndexError }}</p>
      <p v-else-if="knowledgeModelTested" class="ai-status-success" role="status">本地语义模型可用</p>
    </div>
    <div class="ai-settings-actions"><Button class="ghost-button" type="secondary" @click="saveAiSettings"><template #icon><AppIcon name="check" :size="14" /></template>保存配置</Button><Button class="primary-button" type="primary" :disabled="aiBusy" @click="testAiConnection">{{ aiBusy ? '连接中…' : '测试连接' }}</Button></div><p v-if="aiStatus === 'saved'" class="ai-status-success" role="status">AI 服务配置已保存</p><p v-else-if="aiStatus === 'connected'" class="ai-status-success">AI 服务已连接，模型 {{ aiSettings.model }} 可用</p><Alert v-if="aiError" class="ai-settings-alert" type="error" show-icon :message="aiError" /></div>
  <div v-show="settingsTab === 'reading'" class="settings-card font-settings-card">
    <div class="font-settings-heading"><div><span class="section-kicker">阅读偏好</span><h2>字体与排版</h2></div><span>自动保存</span></div>
    <FontPicker label="正文字体" :model-value="store.readerSettings.fontFamily" :fallback-family="defaultTokens.reader.fontFamily" @update:model-value="store.updateSettings({ fontFamily: $event })" />
    <div class="interface-font-setting">
      <FontPicker compact label="界面字体" default-label="系统默认" :model-value="store.readerSettings.interfaceFontFamily" :fallback-family="interfaceFont" @update:model-value="store.updateSettings({ interfaceFontFamily: $event })" />
      <p>用于菜单、侧栏与按钮。正文单独设置，代码保持等宽。</p>
    </div>
  </div>
  <div v-show="settingsTab === 'editing'" class="settings-card settings-card-wide"><span class="section-kicker">写作</span><h2>编辑器行为</h2><div class="setting-form-grid"><div class="setting-input"><span>默认扩展名</span><Select v-model:value="advancedSettings.defaultExtension" label="默认扩展名"><Option value="md">.md</Option><Option value="markdown">.markdown</Option></Select></div><label class="setting-input">默认代码语言<Input v-model="advancedSettings.defaultCodeLanguage" list="editor-code-languages" /></label><div class="setting-input"><span>文件拖放</span><Select v-model:value="advancedSettings.dropBehavior" label="文件拖放"><Option value="insert">编辑时插入媒体</Option><Option value="open">只打开 Markdown</Option></Select></div></div><Checkbox class="setting-check" v-model:checked="advancedSettings.rememberCodeLanguage">记住上次代码语言</Checkbox><Checkbox class="setting-check" v-model:checked="advancedSettings.emojiAutocomplete">输入 : 时显示 Emoji 建议</Checkbox><Checkbox class="setting-check" v-model:checked="advancedSettings.spellcheck">启用系统拼写检查</Checkbox><Checkbox class="setting-check" v-model:checked="advancedSettings.editorAutoSave">每 60 秒自动保存文件（遇到外部修改时停止）</Checkbox><p class="muted-copy">无论是否启用自动保存，编辑草稿都会即时备份；再次编辑同一文档会自动恢复。</p><Checkbox class="setting-check" v-model:checked="advancedSettings.typewriterMode">打字时让光标保持在屏幕中央</Checkbox><Checkbox class="setting-check" v-model:checked="advancedSettings.rememberRecent">保存最近打开的文档</Checkbox></div>
  <div v-show="settingsTab === 'editing'" class="settings-card"><span class="section-kicker">输入辅助</span><h2>链接识别</h2><Checkbox class="setting-check" v-model:checked="advancedSettings.autoLink">自动把裸网址渲染为链接</Checkbox><p class="muted-copy">关闭后，仍保留明确写出的 Markdown 链接。</p></div>
  <div v-show="settingsTab === 'editing'" class="settings-card"><span class="section-kicker">图片上传</span><h2>PicList</h2><label class="setting-input">服务地址<Input v-model="advancedSettings.picListEndpoint" placeholder="http://127.0.0.1:36677/upload" /></label><label class="setting-input">接口密钥<InputPassword v-model:value="advancedSettings.picListKey" placeholder="可选" /></label><p class="muted-copy">仅连接本机 PicList 服务；图片不会经过墨阅服务器。</p></div>
  <div v-show="settingsTab === 'editing'" class="settings-card"><span class="section-kicker">图片路径</span><h2>相对路径</h2><Checkbox class="setting-check" v-model:checked="advancedSettings.relativeImagePathPrefix">新插入的本地图片路径以 <code>./</code> 开头</Checkbox><p class="muted-copy">应用于导入、粘贴、拖入、下载、整理和重命名；已有引用保持不变。</p></div>
  <div v-show="settingsTab === 'editing'" class="settings-card"><span class="section-kicker">远程图片</span><h2>兼容与隐私</h2><Checkbox class="setting-check" v-model:checked="advancedSettings.remoteImagePrivacy">不向图片服务发送来源信息</Checkbox><p class="muted-copy">默认采用浏览器标准策略，兼容需要来源信息的图床；启用后会以 no-referrer 请求远程图片。</p></div>
  <div v-show="settingsTab === 'editing'" class="settings-card"><span class="section-kicker">导出</span><h2>电子书与打印</h2><p class="muted-copy">HTML / EPUB / PDF / 长图跟随当前主题与排版；桌面端 DOCX / LaTeX 使用 Pandoc；EPUB 内嵌图像、视频和字幕，保留公式、脚注和链接。</p><label class="setting-input">Word 样式模板（可选 .docx）<Input :model-value="advancedSettings.referenceDocx" readonly placeholder="使用 Pandoc 默认样式" /></label><div class="setting-actions"><Button class="ghost-button" type="secondary" @click="chooseDocxReference">选择模板</Button><Button v-if="advancedSettings.referenceDocx" class="ghost-button" type="secondary" @click="advancedSettings.referenceDocx = ''">恢复默认</Button></div><label class="setting-row"><span>EPUB 目录层级 <b>H{{ advancedSettings.epubChapterDepth }}</b></span><Slider v-model:value="advancedSettings.epubChapterDepth" aria-label-for-handle="EPUB 目录层级" :min="1" :max="6" /></label><div class="setting-form-grid"><div class="setting-input"><span>纸张</span><Select v-model:value="advancedSettings.printPageSize" label="纸张"><Option value="A4">A4</Option><Option value="Letter">Letter</Option></Select></div><label class="setting-input">页边距（mm）<InputNumber v-model:value="advancedSettings.printMargin" :min="8" :max="40" /></label><label class="setting-input">页眉<Input v-model="advancedSettings.printHeader" /></label><label class="setting-input">页脚<Input v-model="advancedSettings.printFooter" /></label></div><Checkbox class="setting-check" v-model:checked="advancedSettings.printBackground">打印主题背景</Checkbox></div>
  <div v-show="settingsTab === 'reading'" class="settings-card"><span class="section-kicker">阅读</span><h2>阅读偏好</h2><label class="setting-row"><span>正文宽度 <b>{{ store.readerSettings.width }}px</b></span><Slider :value="store.readerSettings.width" aria-label-for-handle="正文宽度" :min="620" :max="1280" :step="10" @update:value="changeSetting('width', Number($event))" /></label><label class="setting-row"><span>字号 <b>{{ store.readerSettings.fontSize }}px</b></span><Slider :value="store.readerSettings.fontSize" aria-label-for-handle="字号" :min="15" :max="24" :step="1" @update:value="changeSetting('fontSize', Number($event))" /></label><label class="setting-row"><span>行距 <b>{{ store.readerSettings.lineHeight }}</b></span><Slider :value="store.readerSettings.lineHeight" aria-label-for-handle="行距" :min="1.4" :max="2.2" :step=".05" @update:value="changeSetting('lineHeight', Number($event))" /></label><div class="setting-toggle-row"><span>显示阅读进度</span><Switch v-model:checked="advancedSettings.showReadingProgress" aria-label="显示阅读进度" /></div><div class="setting-toggle-row"><span>专注阅读</span><Switch :checked="store.mode === 'focus'" :disabled="!store.currentDocument" aria-label="专注阅读" @change="toggleFocusMode" /></div></div><div v-show="settingsTab === 'reading'" class="settings-card translation-settings-card">
    <span class="section-kicker">辅助功能</span>
    <h2>翻译与解释</h2>
    <p class="muted-copy">服务标识保存在本机。划词翻译和解释使用下方配置的 AI 服务。</p>
    <label class="setting-input">服务标识<Input v-model="customProvider" :disabled="translationProviderBusy" placeholder="例如：local-llm / my-translator" @keydown.enter="submitOnEnter($event, saveTranslationProvider)" /></label>
    <Button class="primary-button" type="primary" :disabled="translationProviderBusy" @click="saveTranslationProvider">
      <template #icon><AppIcon name="check" :size="14" /></template>保存配置
    </Button>
    <Alert v-if="translationProviderError" class="ai-settings-alert" type="error" show-icon :message="translationProviderError" />
  </div>
  <div v-show="settingsTab === 'shortcuts'" class="settings-card shortcuts-card"><span class="section-kicker">快捷操作</span><h2>快捷键</h2><div class="shortcut-row"><span>全局搜索</span><kbd>Ctrl / Cmd + K</kbd></div><div class="shortcut-row"><span>当前文档搜索</span><kbd>Ctrl / Cmd + F</kbd></div><div class="shortcut-row"><span>阅读缩放</span><kbd>Ctrl / Cmd + + / -</kbd></div><div class="shortcut-row"><span>专注模式</span><kbd>F</kbd></div><div class="shortcut-row"><span>退出聚焦</span><kbd>Esc</kbd></div><div class="shortcut-row"><span>切换区域</span><kbd>↑ ↓</kbd></div></div><div v-show="settingsTab === 'extensions'" class="settings-card extensions-card"><div class="extensions-head"><div><span class="section-kicker">插件中心</span><h2>插件扩展</h2></div><Button class="ghost-button" type="secondary" @click="notify('插件运行时将在后续版本启用')"><template #icon><AppIcon name="plugin" :size="14" /></template>打开插件目录</Button></div><div class="extension-filter"><AppIcon name="search" :size="14" /><span>按需扩展阅读能力</span></div><div class="extension-list"><div class="extension-item"><span class="extension-icon purple"><AppIcon name="sparkle" :size="17" /></span><span><b>AI 阅读助手</b><small>总结、解释与问答适配器</small></span><Button type="secondary" @click="notify('请先在翻译与解释中配置服务')">配置</Button></div><div class="extension-item"><span class="extension-icon green"><AppIcon name="download" :size="17" /></span><span><b>导出增强</b><small>为阅读内容准备更多导出格式</small></span><Button type="secondary" @click="notify('导出增强将在下一阶段接入')">安装</Button></div><div class="extension-item"><span class="extension-icon pink"><AppIcon name="components" :size="17" /></span><span><b>思维导图</b><small>把长文转换为结构化视图</small></span><Button type="secondary" @click="notify('插件运行时暂未启用')">安装</Button></div></div><div class="knowledge-tools-card"><div class="knowledge-tools-head"><div><span class="section-kicker">知识库工具</span><h2>问答辅助能力</h2></div><span class="muted-copy">已启用 {{ enabledToolCount }} 项</span></div><p class="muted-copy">在知识库问答时，AI 可按需调用以下工具获取补充信息。工具默认关闭，开启后才会生效；工具结果仅作参考，不会冒充资料原文。</p><div class="knowledge-tools-list"><div class="knowledge-tool-item"><span class="knowledge-tool-icon"><AppIcon name="search" :size="16" /></span><span class="knowledge-tool-info"><b>联网检索</b><small>在互联网上检索公开信息，作为补充证据</small></span><Switch v-model:checked="toolSettings.enabled.web_search" aria-label="联网检索" @change="persistToolSettings" /></div><div class="knowledge-tool-item"><span class="knowledge-tool-icon"><AppIcon name="link" :size="16" /></span><span class="knowledge-tool-info"><b>网页抓取</b><small>抓取指定公开网页的文本内容</small></span><Switch v-model:checked="toolSettings.enabled.fetch_url" aria-label="网页抓取" @change="persistToolSettings" /></div><div class="knowledge-tool-item"><span class="knowledge-tool-icon"><AppIcon name="file" :size="16" /></span><span class="knowledge-tool-info"><b>读取资料原文</b><small>读取当前知识库收录文档的原文（仅限已收录）</small></span><Switch v-model:checked="toolSettings.enabled.read_file" aria-label="读取资料原文" @change="persistToolSettings" /></div><div class="knowledge-tool-item"><span class="knowledge-tool-icon"><AppIcon name="components" :size="16" /></span><span class="knowledge-tool-info"><b>自定义 HTTP 请求</b><small>调用自定义 HTTP API（需配置基础地址）</small></span><Switch v-model:checked="toolSettings.enabled.http_request" aria-label="自定义 HTTP 请求" @change="persistToolSettings" /></div></div><div v-if="toolSettings.enabled.http_request" class="knowledge-tool-config"><label class="setting-input">基础地址<Input v-model="toolSettings.httpUrl" spellcheck="false" placeholder="https://api.example.com/v1" @change="persistToolSettings" /></label><label class="setting-input">接口密钥<InputPassword v-model:value="toolSettings.httpKey" autocomplete="off" placeholder="可选，仅当前会话使用" @change="persistToolSettings" /></label><p class="muted-copy">仅允许公开的 http/https 地址；相对路径会拼接在基础地址之后。</p></div></div></div></div></section>
</template>
