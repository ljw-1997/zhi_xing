import assert from 'node:assert/strict'
import test from 'node:test'
import { collectEmbeddedMediaMetadata } from '../src/modules/knowledge/services/embeddedMediaMetadata.ts'

test('collects names, sizes and MIME types for nested embedded image and attachment nodes', () => {
  const content = {
    type: 'doc',
    content: [{
      type: 'blockquote',
      content: [
        {
          type: 'embeddedImage',
          attrs: {
            path: 'user/note/embedded-media/image.png',
            name: 'image.png',
            size: 20 * 1024 * 1024,
            mimeType: 'image/png',
          },
        },
        {
          type: 'embeddedAttachment',
          attrs: {
            path: 'user/note/embedded-media/report.pdf',
            name: 'report.pdf',
            size: 2048,
            mimeType: 'application/pdf',
          },
        },
      ],
    }],
  }

  const metadata = collectEmbeddedMediaMetadata(content)
  assert.deepEqual(metadata.get('user/note/embedded-media/image.png'), {
    name: 'image.png',
    size: 20 * 1024 * 1024,
    contentType: 'image/png',
    nodeType: 'embeddedImage',
  })
  assert.deepEqual(metadata.get('user/note/embedded-media/report.pdf'), {
    name: 'report.pdf',
    size: 2048,
    contentType: 'application/pdf',
    nodeType: 'embeddedAttachment',
  })
})

test('ignores malformed or incomplete embedded media metadata', () => {
  const metadata = collectEmbeddedMediaMetadata({
    type: 'doc',
    content: [
      { type: 'embeddedAttachment', attrs: { path: 'user/note/embedded-media/unknown.pdf', size: 0 } },
      { type: 'embeddedImage', attrs: { path: '', size: 10 } },
      { type: 'paragraph', attrs: { path: 'not-a-media-node', size: 100 } },
      null,
    ],
  })

  assert.equal(metadata.size, 1)
  assert.deepEqual(metadata.get('user/note/embedded-media/unknown.pdf'), {
    name: undefined,
    size: undefined,
    contentType: undefined,
    nodeType: 'embeddedAttachment',
  })
})
