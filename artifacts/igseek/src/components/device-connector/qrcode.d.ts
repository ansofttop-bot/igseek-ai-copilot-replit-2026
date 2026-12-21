declare module "qrcode" {
  const renderer: {
    toDataURL(value: string, options: { width: number; margin: number; errorCorrectionLevel: "M" }): Promise<string>;
  };
  export default renderer;
}
