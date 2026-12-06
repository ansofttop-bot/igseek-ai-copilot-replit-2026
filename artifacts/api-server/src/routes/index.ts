import { Router, type IRouter } from "express";
import healthRouter from "./health";
import importedRouter from "./imported";

const router: IRouter = Router();

router.use(healthRouter);
router.use(importedRouter);

export default router;
