import { useKeyboard } from "@opentui/react"
import { useState } from "react"
import type { ApprovalChoice, UserRequest, UserResponse } from "../../runtime/contracts/events"
import { KeyHints, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import { useTheme } from "../theme-context"

const CHOICE_LABEL: Record<ApprovalChoice, string> = {
  once: "Allow once",
  session: "Allow for this session",
  always: "Always allow",
  deny: "Deny",
}

const CHOICE_KEY: Record<ApprovalChoice, string> = { once: "y", session: "s", always: "a", deny: "n" }

/**
 * Inline panel above the composer, so the transcript that led to the request stays visible.
 * Deny is the default selection and Esc denies, so a stray Enter can never approve.
 */
export function PermissionDialog({
  request,
  onRespond,
  width,
}: {
  request: UserRequest
  onRespond: (response: UserResponse) => void
  width: number
}) {
  const { theme } = useTheme()
  const [index, setIndex] = useState(0)
  const [value, setValue] = useState("")

  if (request.kind === "approval") {
    const choices: ApprovalChoice[] = ["deny", ...request.choices.filter((c) => c !== "deny")]
    return (
      <ApprovalBody
        request={request}
        choices={choices}
        index={index}
        setIndex={setIndex}
        onRespond={onRespond}
        width={width}
      />
    )
  }

  if (request.kind === "clarify") {
    const q = request.questions[0]
    return (
      <PanelFrame title="The agent has a question" tone="info">
        {q ? (
          <ClarifyBody
            question={q}
            onAnswer={(answer) => onRespond({ kind: "clarify", answers: { [q.id]: answer } })}
          />
        ) : (
          <text fg={theme.muted}>No question payload.</text>
        )}
      </PanelFrame>
    )
  }

  return (
    <PanelFrame title={request.kind === "sudo" ? "Administrator password" : "Secret required"} tone="warning">
      <text fg={theme.muted}>{request.prompt}</text>
      <box flexDirection="row" marginTop={1}>
        <text fg={theme.accent}>› </text>
        <input
          focused
          flexGrow={1}
          value={"•".repeat(value.length)}
          placeholder="Type and press enter; esc to decline"
          placeholderColor={theme.subtle}
          textColor={theme.fg}
          backgroundColor={theme.elevated}
          focusedBackgroundColor={theme.elevated}
          onInput={(v: string) => {
            // The input shows bullets; reconstruct the real value from appended/removed characters.
            setValue((prev) =>
              v.length < prev.length ? prev.slice(0, v.length) : prev + v.slice(prev.length),
            )
          }}
          onSubmit={() => onRespond({ kind: "value", value })}
        />
      </box>
      <MaskedEscape onEscape={() => onRespond({ kind: "value", value: "" })} />
    </PanelFrame>
  )
}

function MaskedEscape({ onEscape }: { onEscape: () => void }) {
  useKeyboard((key) => {
    if (key.name === "escape") {
      key.preventDefault()
      onEscape()
    }
  })
  return null
}

function PanelFrame({
  title,
  tone,
  children,
}: {
  title: string
  tone: "warning" | "info"
  children: React.ReactNode
}) {
  const { theme } = useTheme()
  const color = tone === "warning" ? theme.warning : theme.info
  return (
    <box
      flexDirection="column"
      border={["left"]}
      borderColor={color}
      backgroundColor={theme.elevated}
      paddingLeft={1}
      paddingRight={1}
      marginLeft={1}
      marginRight={1}
      flexShrink={0}
    >
      <text fg={color}>
        {glyphs.approval} {title}
      </text>
      {children}
    </box>
  )
}

function ApprovalBody({
  request,
  choices,
  index,
  setIndex,
  onRespond,
  width,
}: {
  request: Extract<UserRequest, { kind: "approval" }>
  choices: ApprovalChoice[]
  index: number
  setIndex: (fn: (i: number) => number) => void
  onRespond: (r: UserResponse) => void
  width: number
}) {
  const { theme } = useTheme()
  useKeyboard((key) => {
    key.preventDefault()
    if (key.name === "escape") return onRespond({ kind: "approval", choice: "deny" })
    if (key.name === "up" || key.name === "left") return setIndex((i) => Math.max(0, i - 1))
    if (key.name === "down" || key.name === "right" || key.name === "tab")
      return setIndex((i) => Math.min(choices.length - 1, i + 1))
    if (key.name === "return") return onRespond({ kind: "approval", choice: choices[index] ?? "deny" })
    const byKey = choices.find((c) => CHOICE_KEY[c] === key.name)
    if (byKey) onRespond({ kind: "approval", choice: byKey })
  })
  const commandLines = request.command.split("\n").slice(0, 8)
  return (
    <PanelFrame title={`Approve ${request.toolName ?? "command"}?`} tone="warning">
      {request.description ? <text fg={theme.muted}>{truncate(request.description, width - 8)}</text> : null}
      <box flexDirection="column" marginTop={1} backgroundColor={theme.surface} paddingLeft={1}>
        {commandLines.map((line, i) => (
          <text key={i} fg={theme.fg}>
            {line || " "}
          </text>
        ))}
      </box>
      <box flexDirection="row" gap={2} marginTop={1}>
        {choices.map((choice, i) => (
          <text
            key={choice}
            fg={i === index ? theme.bg : theme.muted}
            bg={i === index ? (choice === "deny" ? theme.error : theme.accent) : undefined}
          >
            {` ${CHOICE_LABEL[choice]} (${CHOICE_KEY[choice]}) `}
          </text>
        ))}
      </box>
      <box marginTop={1}>
        <KeyHints
          hints={[
            ["←→", "choose"],
            ["enter", "confirm"],
            ["esc", "deny"],
          ]}
        />
      </box>
    </PanelFrame>
  )
}

function ClarifyBody({
  question,
  onAnswer,
}: {
  question: { id: string; question: string; choices: string[] }
  onAnswer: (answer: string | null) => void
}) {
  const { theme } = useTheme()
  const [index, setIndex] = useState(0)
  const [text, setText] = useState("")
  const hasChoices = question.choices.length > 0
  useKeyboard((key) => {
    if (key.name === "escape") {
      key.preventDefault()
      onAnswer(null)
    } else if (hasChoices && key.name === "down") {
      key.preventDefault()
      setIndex((i) => Math.min(question.choices.length - 1, i + 1))
    } else if (hasChoices && key.name === "up") {
      key.preventDefault()
      setIndex((i) => Math.max(0, i - 1))
    } else if (hasChoices && key.name === "return") {
      key.preventDefault()
      onAnswer(question.choices[index] ?? null)
    }
  })
  return (
    <box flexDirection="column">
      <text fg={theme.fg}>{question.question}</text>
      {hasChoices ? (
        question.choices.map((c, i) => (
          <text
            key={c}
            fg={i === index ? theme.fg : theme.muted}
            bg={i === index ? theme.selection : undefined}
          >
            {i === index ? "› " : "  "}
            {c}
          </text>
        ))
      ) : (
        <box flexDirection="row" marginTop={1}>
          <text fg={theme.accent}>› </text>
          <input
            focused
            flexGrow={1}
            value={text}
            placeholder="Answer and press enter; esc to skip"
            placeholderColor={theme.subtle}
            textColor={theme.fg}
            backgroundColor={theme.elevated}
            focusedBackgroundColor={theme.elevated}
            onInput={setText}
            onSubmit={() => onAnswer(text)}
          />
        </box>
      )}
    </box>
  )
}
