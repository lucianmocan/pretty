'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Crop,
  Eraser,
  LoaderCircle,
  ImagePlus,
  RotateCcw,
  Circle as CircleIcon,
  Triangle as TriangleIcon,
  Diamond as DiamondIcon,
  Hexagon as HexagonIcon,
  Star as StarIcon,
  RectangleHorizontal,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
} from 'lucide-react'
import { ImageCropDialog, type CropRequest, type CropResult } from '@/components/canvas/image-crop-dialog'
import { ColorPicker, TEXT_COLOR_PRESETS } from '@/components/editor/bubble-toolbar'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { IconField } from '@/components/ui/icon-field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadiusIcon } from '@/components/ui/radius-icon'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Toggle } from '@/components/ui/toggle'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { replaceImageSource } from '@/lib/editor/replace-image-source'
import { removeImageBackground } from '@/lib/images/background-removal'
import { friendlyBackgroundProgress } from '@/lib/images/background-removal-progress'
import {
  clearBackgroundRemovalState,
  getBackgroundRemovalState,
  setBackgroundRemovalState,
  useBackgroundRemovalState,
  type BackgroundRemovalState,
} from '@/lib/images/background-removal-state'
import { useLocalImageSrc } from '@/lib/images/use-local-image-src'
import { croppedImageFrameSize, normalizeImageCrop } from '@/lib/layout/image-crop'
import { normalizeImageEffects, type ImageEffectPreview } from '@/lib/layout/image-effects'
import { IMAGE_CLIP_SHAPES } from '@/lib/layout/image-shapes'
import { findNode } from '@/lib/layout/tree-utils'
import type { ImageClipShape, ImageTintMode, LayoutNode } from '@/lib/layout/types'
import { compactNumber } from '@/lib/tiptap/text-typography'
import { getUndoManager, getYDoc } from '@/lib/yjs/doc-store'
import { toPlainTree, updateImageProps, updateNodeSize } from '@/lib/yjs/layout-store'

function ImageAdjustmentControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onPreview,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  onPreview: (value: number | null) => void
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState({ value, draftValue: value })
  if (draft.value !== value) setDraft({ value, draftValue: value })
  const draftValue = draft.draftValue

  return (
    <div className="scripture-image-adjustment">
      <div className="scripture-image-adjustment-heading">
        <span>{label}</span>
        <output>{compactNumber(draftValue)}{unit}</output>
      </div>
      <Slider
        min={min}
        max={max}
        step={step}
        value={[draftValue]}
        aria-label={label}
        onValueChange={([next]) => {
          setDraft({ value, draftValue: next })
          onPreview(next)
        }}
        onValueCommit={([next]) => {
          onChange(next)
          onPreview(null)
        }}
      />
    </div>
  )
}

function ShapePreview({ shape }: { shape: ImageClipShape }) {
  const className = 'scripture-shape-select-preview size-4'
  if (shape === 'circle') return <CircleIcon className={className} aria-hidden="true" />
  if (shape === 'ellipse') return <CircleIcon className={`${className} is-ellipse`} aria-hidden="true" />
  if (shape === 'triangle') return <TriangleIcon className={className} aria-hidden="true" />
  if (shape === 'diamond') return <DiamondIcon className={className} aria-hidden="true" />
  if (shape === 'hexagon') return <HexagonIcon className={className} aria-hidden="true" />
  if (shape === 'star') return <StarIcon className={className} aria-hidden="true" />
  return <RectangleHorizontal className={className} aria-hidden="true" />
}

export function ImageInspector({
  docId,
  node,
  sizeControls,
  canEditPage,
  onImageEffectPreviewChange,
}: {
  docId: string
  node: LayoutNode
  sizeControls: ReactNode
  canEditPage: (pageId: string) => boolean
  onImageEffectPreviewChange: (preview: ImageEffectPreview | null) => void
}) {
  const { doc } = getYDoc(docId)
  const imageSrc = node.src
  const cropDialogSrc = useLocalImageSrc(imageSrc)
  const [cropRequest, setCropRequest] = useState<CropRequest | null>(null)
  const replaceImageInputRef = useRef<HTMLInputElement>(null)
  const [replacingImage, setReplacingImage] = useState(false)
  const [replaceImageError, setReplaceImageError] = useState<string | null>(null)
  const backgroundRemoval = useBackgroundRemovalState(docId, node.id)

  useEffect(() => () => onImageEffectPreviewChange(null), [docId, node.id, onImageEffectPreviewChange])

  const clipShape = node.clipShape ?? 'none'
  const effects = normalizeImageEffects(node)
  const hasAdjustments = effects.opacity !== 100 || effects.brightness !== 100 || effects.contrast !== 100 ||
    effects.saturation !== 100 || effects.hue !== 0 || effects.grayscale !== 0 || effects.blur !== 0

  function previewImageEffect(key: keyof typeof effects, value: number | null) {
    onImageEffectPreviewChange(value == null
      ? null
      : { nodeId: node.id, effects: { ...effects, [key]: value } })
  }

  async function handleRemoveBackground() {
    if (!imageSrc || backgroundRemoval?.status === 'running') return
    const undoManager = getUndoManager(docId)
    const operationId = crypto.randomUUID()
    const isCurrent = () => getBackgroundRemovalState(docId, node.id)?.operationId === operationId
    const updateRemoval = (state: Omit<BackgroundRemovalState, 'nodeId' | 'operationId'>) =>
      setBackgroundRemovalState(docId, { ...state, nodeId: node.id, operationId })
    updateRemoval({
      status: 'running',
      label: 'Starting background removal',
      detail: 'Preparing the on-device image model…',
      progress: 2,
    })
    try {
      if (!canEditPage(docId)) {
        clearBackgroundRemovalState(docId, node.id)
        return
      }
      const blob = await removeImageBackground(imageSrc, (label, current, total) => {
        const operation = getBackgroundRemovalState(docId, node.id)
        if (operation?.operationId !== operationId) return
        updateRemoval({
          status: 'running',
          ...friendlyBackgroundProgress(label, current, total, operation.progress ?? 0),
        })
      })
      if (!isCurrent()) return
      updateRemoval({
        status: 'running',
        label: 'Saving result',
        detail: 'Adding the transparent image to your document.',
        progress: 99,
      })
      const applied = await replaceImageSource(doc, undoManager, {
        nodeId: node.id,
        expectedSrc: imageSrc,
        blob,
        canCommit: () => isCurrent() && canEditPage(docId),
      })
      if (!isCurrent()) return
      if (!applied) {
        clearBackgroundRemovalState(docId, node.id)
        return
      }

      updateRemoval({
        status: 'success',
        label: 'Background removed',
        detail: 'The transparent image is ready.',
        progress: 100,
      })
      window.setTimeout(() => {
        if (isCurrent()) {
          clearBackgroundRemovalState(docId, node.id)
        }
      }, 2500)
    } catch (err) {
      if (!isCurrent()) return
      console.error('Background removal failed', err)
      updateRemoval({
        status: 'error',
        label: 'Background removal failed',
        detail: err instanceof Error ? err.message : 'Try again in a moment.',
        progress: null,
      })
    }
  }

  async function handleReplaceImage(file: File) {
    if (!imageSrc || replacingImage) return
    setReplacingImage(true)
    setReplaceImageError(null)
    const removalId = getBackgroundRemovalState(docId, node.id)?.operationId
    try {
      const applied = await replaceImageSource(doc, getUndoManager(docId), {
        nodeId: node.id,
        expectedSrc: imageSrc,
        blob: file,
        resetCrop: true,
        canCommit: () => canEditPage(docId),
      })
      if (applied && getBackgroundRemovalState(docId, node.id)?.operationId === removalId) {
        clearBackgroundRemovalState(docId, node.id)
      }
    } catch (cause) {
      console.error('Image replacement failed', cause)
      setReplaceImageError(cause instanceof Error ? cause.message : 'The replacement image could not be uploaded.')
    } finally {
      setReplacingImage(false)
    }
  }

  function handleApplyCrop(result: CropResult) {
    const crop = normalizeImageCrop(result)
    updateImageProps(doc, result.nodeId, {
      ...crop,
      intrinsicWidth: result.intrinsicWidth,
      intrinsicHeight: result.intrinsicHeight,
    })
    const currentTree = toPlainTree(doc)
    const targetNode = currentTree ? findNode(currentTree, result.nodeId) : null
    if (targetNode?.kind === 'image' && targetNode.width == null && targetNode.height == null) {
      const element = Array.from(document.querySelectorAll<HTMLElement>('[data-node-id]'))
        .find((candidate) => candidate.dataset.nodeId === result.nodeId)
      const size = croppedImageFrameSize({
        renderedWidth: element?.offsetWidth,
        renderedHeight: element?.offsetHeight,
        naturalWidth: result.intrinsicWidth,
        naturalHeight: result.intrinsicHeight,
        crop,
      })
      updateNodeSize(doc, result.nodeId, size)
    }
  }

  return (
    <>
      <CardContent className="flex flex-col gap-5">
        <div className="scripture-inspector-section">
          <h3>Image block</h3>
          <div className="scripture-inspector-stack">
            <Label>Alt text</Label>
            <Input
              value={node.alt ?? ''}
              placeholder="Describe the image"
              onChange={(e) => updateImageProps(doc, node.id, {
                alt: e.target.value,
                // Legacy images used alt text as a live Layers-panel
                // fallback. Snapshot that old default into a real label
                // on the first alt edit so the two fields become
                // independent without visibly renaming the layer.
                ...(!node.label?.trim() && { label: node.alt?.trim() || 'Image' }),
              })}
            />
          </div>
          {node.src && (
            <div className="scripture-image-actions">
              <input
                ref={replaceImageInputRef}
                className="hidden"
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void handleReplaceImage(file)
                }}
              />
              <div className="scripture-image-action-grid">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!cropDialogSrc}
                  onClick={() =>
                    cropDialogSrc && setCropRequest({
                      nodeId: node.id,
                      src: cropDialogSrc,
                      cropX: node.cropX ?? 0,
                      cropY: node.cropY ?? 0,
                      cropWidth: node.cropWidth ?? 1,
                      cropHeight: node.cropHeight ?? 1,
                    })
                  }
                >
                  <Crop /> Crop
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={replacingImage}
                  onClick={() => replaceImageInputRef.current?.click()}
                >
                  {replacingImage ? <LoaderCircle className="animate-spin" /> : <ImagePlus />}
                  Replace
                </Button>
              </div>
              <Button
                className="w-full"
                variant="secondary"
                size="sm"
                disabled={backgroundRemoval?.status === 'running'}
                onClick={handleRemoveBackground}
              >
                {backgroundRemoval?.status === 'running' ? <LoaderCircle className="animate-spin" /> : <Eraser />}
                {backgroundRemoval?.status === 'error' ? 'Try background removal again' : 'Remove background'}
              </Button>
              {replaceImageError && <p className="scripture-error-text" role="alert">{replaceImageError}</p>}
            </div>
          )}
        </div>

        <Separator />
        {sizeControls}

        <Separator />
        <div className="scripture-inspector-section">
          <h3>Adjustments</h3>
          <div className="scripture-image-adjustments">
            <ImageAdjustmentControl label="Opacity" value={effects.opacity} min={0} max={100} unit="%" onPreview={(value) => previewImageEffect('opacity', value)} onChange={(opacity) => updateImageProps(doc, node.id, { opacity })} />
            <ImageAdjustmentControl label="Brightness" value={effects.brightness} min={0} max={200} unit="%" onPreview={(value) => previewImageEffect('brightness', value)} onChange={(brightness) => updateImageProps(doc, node.id, { brightness })} />
            <ImageAdjustmentControl label="Contrast" value={effects.contrast} min={0} max={200} unit="%" onPreview={(value) => previewImageEffect('contrast', value)} onChange={(contrast) => updateImageProps(doc, node.id, { contrast })} />
            <ImageAdjustmentControl label="Saturation" value={effects.saturation} min={0} max={200} unit="%" onPreview={(value) => previewImageEffect('saturation', value)} onChange={(saturation) => updateImageProps(doc, node.id, { saturation })} />
            <ImageAdjustmentControl label="Hue" value={effects.hue} min={-180} max={180} unit="°" onPreview={(value) => previewImageEffect('hue', value)} onChange={(hue) => updateImageProps(doc, node.id, { hue })} />
            <ImageAdjustmentControl label="Grayscale" value={effects.grayscale} min={0} max={100} unit="%" onPreview={(value) => previewImageEffect('grayscale', value)} onChange={(grayscale) => updateImageProps(doc, node.id, { grayscale })} />
            <ImageAdjustmentControl label="Blur" value={effects.blur} min={0} max={20} step={0.5} unit="px" onPreview={(value) => previewImageEffect('blur', value)} onChange={(blur) => updateImageProps(doc, node.id, { blur })} />
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="scripture-image-reset-adjustments"
            disabled={!hasAdjustments}
            onClick={() => updateImageProps(doc, node.id, {
              opacity: 100,
              brightness: 100,
              contrast: 100,
              saturation: 100,
              hue: 0,
              grayscale: 0,
              blur: 0,
            })}
          >
            <RotateCcw /> Reset adjustments
          </Button>
        </div>

        <Separator />
        <div className="scripture-inspector-section">
          <h3>Rotate &amp; flip</h3>
          <div className="scripture-image-adjustments">
            <ImageAdjustmentControl
              label="Rotation"
              value={effects.rotation}
              min={0}
              max={359}
              unit="°"
              onPreview={(value) => previewImageEffect('rotation', value)}
              onChange={(rotation) => updateImageProps(doc, node.id, { rotation })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Toggle
              variant="outline"
              size="sm"
              className="w-full justify-start data-[state=on]:border-primary/30 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
              pressed={effects.flipHorizontal}
              aria-label={effects.flipHorizontal ? 'Unflip horizontally' : 'Flip horizontally'}
              title={effects.flipHorizontal ? 'Unflip horizontally' : 'Flip horizontally'}
              onPressedChange={(pressed) => updateImageProps(doc, node.id, { flipHorizontal: pressed })}
            >
              <FlipHorizontal2 /> Flip H
            </Toggle>
            <Toggle
              variant="outline"
              size="sm"
              className="w-full justify-start data-[state=on]:border-primary/30 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
              pressed={effects.flipVertical}
              aria-label={effects.flipVertical ? 'Unflip vertically' : 'Flip vertically'}
              title={effects.flipVertical ? 'Unflip vertically' : 'Flip vertically'}
              onPressedChange={(pressed) => updateImageProps(doc, node.id, { flipVertical: pressed })}
            >
              <FlipVertical2 /> Flip V
            </Toggle>
          </div>
          {(effects.rotation !== 0 || effects.flipHorizontal || effects.flipVertical) && (
            <Button
              variant="ghost"
              size="xs"
              className="scripture-image-reset-adjustments"
              onClick={() => updateImageProps(doc, node.id, { rotation: 0, flipHorizontal: false, flipVertical: false })}
            >
              <RotateCw /> Reset rotation
            </Button>
          )}
        </div>

        <Separator />
        <div className="scripture-inspector-section">
          <h3>Tint</h3>
          <div className="flex items-center justify-between gap-2">
            <ColorPicker
              label="Tint color"
              value={node.tintColor ?? null}
              presets={TEXT_COLOR_PRESETS}
              allowAlpha={false}
              onChange={(tintColor) => updateImageProps(doc, node.id, { tintColor })}
              onClear={() => updateImageProps(doc, node.id, { tintColor: null })}
            />
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={node.tintMode ?? 'duotone'}
              onValueChange={(value) => value && updateImageProps(doc, node.id, { tintMode: value as ImageTintMode })}
            >
              <ToggleGroupItem value="duotone">Duotone</ToggleGroupItem>
              <ToggleGroupItem value="silhouette">Silhouette</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <p className="scripture-inspector-hint">
            Duotone keeps shading; silhouette flattens to one flat color.
          </p>
        </div>

        <Separator />
        <div className="scripture-inspector-section is-collapsed" data-default-collapsed>
          <h3>Mask</h3>
          <div className="scripture-inspector-row">
            <Label>Shape</Label>
            <Select
              value={clipShape}
              onValueChange={(value) => updateImageProps(doc, node.id, { clipShape: value as ImageClipShape })}
            >
              <SelectTrigger size="sm" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent size="sm" className="scripture-shape-select-content">
                {IMAGE_CLIP_SHAPES.map((shape) => (
                  <SelectItem className="scripture-shape-select-item" key={shape.value} value={shape.value}>
                    <ShapePreview shape={shape.value} />
                    {shape.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {clipShape === 'none' && (
            <div className="scripture-inspector-row">
              <Label>Corner radius</Label>
              <div className="w-20">
                <IconField
                  icon={<RadiusIcon />}
                  title="Corner radius"
                  value={node.radius ?? 0}
                  onChange={(radius) => updateImageProps(doc, node.id, { radius })}
                />
              </div>
            </div>
          )}
        </div>
      </CardContent>
      <ImageCropDialog
        request={cropRequest?.nodeId === node.id ? cropRequest : null}
        onOpenChange={(open) => !open && setCropRequest(null)}
        onApply={handleApplyCrop}
      />
    </>
  )
}
