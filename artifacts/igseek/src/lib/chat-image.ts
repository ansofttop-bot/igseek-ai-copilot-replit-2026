import { generateImage } from "./openrouter-image";
import { describeImage, prepareImagePrompt } from "./image-prompt";
import { completeImageSlot, refundImageSlot, reserveImageSlot } from "./image-quota-store";
import type { ToolArgs } from "./chat-tools";

type ImageContext = {
  instruction: string;
  actor: string;
  pro: boolean;
  editing: boolean;
  references: { dataUrl: string; mimeType?: string }[];
  signal: AbortSignal;
  send: (event: string, data: string) => void;
  deliver: (dataUrl: string) => void;
};

// Direct, model-requested and recovery paths share one operation per turn.
// Neither an old chat image nor a successful queue submission is a result.
export function createImageOperation(ctx: ImageContext) {
  let attempted = false;
  const ru = /[а-яё]/i.test(ctx.instruction);
  const emit = (event: string, payload: unknown) => ctx.send(event, JSON.stringify(payload));
  const fail = (error: string) => {
    emit("image_error", { message: error });
    return { ok: false as const, error };
  };
  return async (id: string, args?: ToolArgs<"generate_image">) => {
    ctx.signal.throwIfAborted();
    if (attempted) return { ok: false as const, error: "image_already_attempted" };
    attempted = true;
    const { scene } = describeImage(ctx.instruction, ctx.editing);
    if (!scene) return fail(ru ? "Уточни, что изобразить." : "Describe what to depict.");
    if (ctx.editing && !ctx.pro)
      return fail(ru ? "Редактирование по образцу доступно в Pro." : "Reference editing requires Pro.");
    if (ctx.editing && ctx.references.length !== 1) {
      return fail(ru ? "Для редактирования прикрепи одно изображение." : "Attach one image to edit.");
    }
    const tier = ctx.pro ? "pro" : "free";
    const slot = await reserveImageSlot(ctx.actor, tier).catch(() => null);
    if (!slot) return fail(ru ? "Не удалось проверить лимит изображений." : "Could not check the image limit.");
    const { used, limit, resetAt } = slot;
    if (!slot.allowed) {
      if (!ctx.pro) {
        emit("image_limit", { scope: "image", used, limit, resetAt });
        return {
          ok: false as const,
          error: ru ? "Достигнут дневной лимит изображений." : "Daily image limit reached.",
        };
      }
      if (ctx.editing)
        return fail(ru ? "Достигнут часовой лимит редактирования." : "Hourly editing limit reached.");
      emit("image_fallback_notice", {
        message: ru
          ? "Достигнут часовой лимит Pro. Использую быструю модель."
          : "Pro hourly limit reached. Using the fast image model.",
        retryAfterMinutes: Math.max(1, Math.ceil((resetAt - Date.now()) / 60_000)),
        limit,
      });
    }
    const title = args?.title?.slice(0, 100) || ctx.instruction.slice(0, 64);
    try {
      ctx.signal.throwIfAborted();
      emit("image_start", { title, prompt: ctx.instruction });
      const prompt = await prepareImagePrompt(ctx.instruction, ctx.editing, ctx.signal, args?.prompt);
      const generated = await generateImage({
        prompt,
        tier,
        signal: ctx.signal,
        originalRequest: ctx.instruction,
        mode: ctx.editing ? "edit" : "generate",
        reference: ctx.editing ? ctx.references[0] : undefined,
        fastOnly: !slot.allowed,
      });
      ctx.signal.throwIfAborted();
      emit("image", {
        id,
        title,
        prompt: ctx.instruction,
        description: args?.description,
        dataUrl: generated.dataUrl,
      });
      ctx.signal.throwIfAborted();
      completeImageSlot(slot.id);
      ctx.deliver(generated.dataUrl);
      if (!ctx.pro) emit("photo_usage", { used, limit, resetAt });
      const message = ctx.editing
        ? ru
          ? "Изображение отредактировано."
          : "Your image has been edited."
        : ru
          ? "Изображение готово."
          : "Your image is ready.";
      return { ok: true as const, message, usedReferenceImages: ctx.editing };
    } catch {
      if (!ctx.pro && slot.id) {
        await refundImageSlot(ctx.actor, "free", slot.id).catch(() =>
          console.warn("Image quota refund not confirmed"),
        );
      }
      ctx.signal.throwIfAborted();
      return fail(
        ru
          ? "Не удалось получить подходящее изображение. Попробуй ещё раз."
          : "Could not get a matching image. Please try again.",
      );
    }
  };
}
