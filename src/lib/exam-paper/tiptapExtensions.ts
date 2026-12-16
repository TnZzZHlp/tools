import { Extension, Mark, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wavyUnderline: {
      setWavyUnderline: () => ReturnType
      toggleWavyUnderline: () => ReturnType
      unsetWavyUnderline: () => ReturnType
    }
    emphasisDot: {
      setEmphasisDot: () => ReturnType
      toggleEmphasisDot: () => ReturnType
      unsetEmphasisDot: () => ReturnType
    }
    paragraphIndent: {
      toggleParagraphIndent: () => ReturnType
      setParagraphIndent: (indent: number) => ReturnType
    }
  }
}

export const WavyUnderline = Mark.create({
  name: 'wavyUnderline',

  parseHTML() {
    return [
      { tag: 'span[data-underline="wave"]' },
      { tag: 'span.exam-wavy-underline' },
      {
        style: 'text-decoration-style',
        getAttrs: (value) => (typeof value === 'string' && value.includes('wavy') ? {} : false),
      },
      {
        style: 'text-decoration',
        getAttrs: (value) => (typeof value === 'string' && value.includes('wavy') ? {} : false),
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-underline': 'wave',
        class: 'exam-wavy-underline',
      }),
      0,
    ]
  },

  addCommands() {
    return {
      setWavyUnderline:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleWavyUnderline:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetWavyUnderline:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },
})

export const EmphasisDot = Mark.create({
  name: 'emphasisDot',

  parseHTML() {
    return [
      { tag: 'span[data-emphasis="dot"]' },
      { tag: 'span.exam-emphasis-dot' },
      {
        style: 'text-emphasis',
        getAttrs: (value) =>
          typeof value === 'string' && value.includes('dot') && !value.includes('none')
            ? {}
            : false,
      },
      {
        style: 'text-emphasis-style',
        getAttrs: (value) =>
          typeof value === 'string' && value.includes('dot') && !value.includes('none')
            ? {}
            : false,
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-emphasis': 'dot',
        class: 'exam-emphasis-dot',
      }),
      0,
    ]
  },

  addCommands() {
    return {
      setEmphasisDot:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleEmphasisDot:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetEmphasisDot:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },
})

export const ParagraphIndent = Extension.create({
  name: 'paragraphIndent',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const attr = element.getAttribute('data-indent')
              if (attr && Number(attr) > 0) return 2
              const styleIndent = element.style?.textIndent ?? ''
              const m = styleIndent.match(/^(\d+(?:\.\d+)?)/)
              if (m?.[1] && Number(m[1]) > 0.4) return 2
              return 0
            },
            renderHTML: (attributes) => {
              if (!attributes.indent || Number(attributes.indent) <= 0) {
                return {}
              }
              return {
                'data-indent': String(attributes.indent),
                style: `text-indent: ${attributes.indent}em`,
              }
            },
          },
        },
      },
    ]
  },

  addCommands() {
    return {
      setParagraphIndent:
        (indent: number) =>
        ({ commands }) =>
          commands.updateAttributes('paragraph', { indent }),
      toggleParagraphIndent:
        () =>
        ({ editor, commands }) => {
          const current = Number(editor.getAttributes('paragraph').indent ?? 0)
          return commands.updateAttributes('paragraph', { indent: current > 0 ? 0 : 2 })
        },
    }
  },
})
