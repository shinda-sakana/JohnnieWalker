"use client"

import { useEffect, useState } from "react"

type SettingsResponse = {
  autoReviewEnabled: boolean
  reviewIntervalMinutes: number
  apiKeyConfigured: boolean
  apiKeyHint: string
  model: string
  baseURL: string
}

const modelOptions = [
  {
    id: "deepseek-chat",
    name: "DeepSeek Chat",
    detail: "通用蒸馏与结构化输出，速度和成本更均衡。",
  },
  {
    id: "deepseek-reasoner",
    name: "DeepSeek Reasoner",
    detail: "适合复杂页面、跨文档归纳和深度推理。",
  },
] as const

export default function Settings() {
  const [enabled, setEnabled] = useState(true)
  const [minutes, setMinutes] = useState(60)
  const [model, setModel] = useState("deepseek-chat")
  const [customModel, setCustomModel] = useState("")
  const [baseURL, setBaseURL] = useState("https://api.deepseek.com")
  const [apiKey, setApiKey] = useState("")
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false)
  const [apiKeyHint, setApiKeyHint] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    fetch("/api/settings")
      .then(async response => {
        if (!response.ok) throw new Error("读取设置失败")
        return response.json() as Promise<SettingsResponse>
      })
      .then(value => {
        setEnabled(value.autoReviewEnabled)
        setMinutes(value.reviewIntervalMinutes)
        setModel(value.model)
        if (!modelOptions.some(option => option.id === value.model)) setCustomModel(value.model)
        setBaseURL(value.baseURL)
        setApiKeyConfigured(value.apiKeyConfigured)
        setApiKeyHint(value.apiKeyHint)
      })
      .catch(cause => setError(cause instanceof Error ? cause.message : "读取设置失败"))
      .finally(() => setLoading(false))
  }, [])

  async function save() {
    setSaving(true)
    setStatus("")
    setError("")
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          autoReviewEnabled: enabled,
          reviewIntervalMinutes: minutes,
          model: customModel.trim() || model,
          baseURL,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        }),
      })
      const value = await response.json()
      if (!response.ok) throw new Error(value.error ?? "保存失败")
      setApiKey("")
      setApiKeyConfigured(value.apiKeyConfigured)
      setApiKeyHint(value.apiKeyHint)
      setStatus("设置已保存，下一次蒸馏将使用新配置。")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  const selectedModel = customModel.trim() || model

  return (
    <section className="page-stack settings-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Workspace preferences</span>
          <h1>设置</h1>
          <p>配置模型连接与自动复盘策略。所有敏感信息仅保存在本机。</p>
        </div>
        <span className={`connection-badge ${apiKeyConfigured ? "connected" : ""}`}>
          <i aria-hidden="true" />
          {apiKeyConfigured ? `API Key 已配置 · ${apiKeyHint}` : "API Key 未配置"}
        </span>
      </header>

      {loading ? (
        <div className="settings-loading">
          <i />
          <i />
          <i />
        </div>
      ) : (
        <div className="settings-layout">
          <section className="settings-section model-settings">
            <header>
              <span className="settings-index">01</span>
              <div>
                <h2>模型连接</h2>
                <p>用于网页探索、结构化蒸馏与 Skills 质量复核。</p>
              </div>
            </header>

            <div className="settings-field">
              <label htmlFor="api-key">DeepSeek API Key</label>
              <div className="secret-input">
                <input
                  id="api-key"
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  autoComplete="off"
                  onChange={event => setApiKey(event.target.value)}
                  placeholder={
                    apiKeyConfigured ? `已配置，末四位 ${apiKeyHint}；留空则保持不变` : "sk-..."
                  }
                />
                <button type="button" onClick={() => setShowKey(current => !current)}>
                  {showKey ? "隐藏" : "显示"}
                </button>
              </div>
              <small>保存后不会再次展示完整密钥；留空不会覆盖已有 Key。</small>
            </div>

            <fieldset className="model-choice">
              <legend>模型</legend>
              <div>
                {modelOptions.map(option => (
                  <button
                    className={!customModel && model === option.id ? "selected" : ""}
                    type="button"
                    onClick={() => {
                      setModel(option.id)
                      setCustomModel("")
                    }}
                    key={option.id}
                  >
                    <span className="radio-mark" aria-hidden="true" />
                    <span>
                      <strong>{option.name}</strong>
                      <small>{option.detail}</small>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="settings-field">
              <label htmlFor="custom-model">
                自定义模型名称 <span>可选</span>
              </label>
              <input
                id="custom-model"
                value={customModel}
                onChange={event => setCustomModel(event.target.value)}
                placeholder="例如 deepseek-chat"
              />
              <small>
                填写后将覆盖上方预设；当前生效模型：<code>{selectedModel}</code>
              </small>
            </div>

            <div className="settings-field">
              <label htmlFor="base-url">API Base URL</label>
              <input
                id="base-url"
                type="url"
                value={baseURL}
                onChange={event => setBaseURL(event.target.value)}
              />
              <small>兼容 OpenAI Chat Completions 的服务地址。</small>
            </div>
          </section>

          <section className="settings-section review-settings">
            <header>
              <span className="settings-index">02</span>
              <div>
                <h2>自动复盘</h2>
                <p>根据用户反馈定期沉淀个性化偏好 Skill。</p>
              </div>
            </header>
            <label className="toggle-row">
              <span>
                <strong>启用自动复盘</strong>
                <small>服务运行期间按设定间隔检查新的反馈。</small>
              </span>
              <input
                type="checkbox"
                checked={enabled}
                onChange={event => setEnabled(event.target.checked)}
              />
              <i aria-hidden="true" />
            </label>
            <div className="settings-field compact-field">
              <label htmlFor="review-minutes">复盘间隔</label>
              <div className="number-input">
                <input
                  id="review-minutes"
                  type="number"
                  min="1"
                  max="10080"
                  value={minutes}
                  disabled={!enabled}
                  onChange={event => setMinutes(Number(event.target.value))}
                />
                <span>分钟</span>
              </div>
              <small>建议保持 60 分钟以上，避免频繁生成低信号版本。</small>
            </div>
          </section>

          <footer className="settings-actions">
            <div>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {status && <p className="save-status">{status}</p>}
            </div>
            <button
              className="primary"
              disabled={saving || !baseURL.trim() || !selectedModel}
              onClick={save}
            >
              {saving ? "保存中…" : "保存设置"}
            </button>
          </footer>
        </div>
      )}
    </section>
  )
}
