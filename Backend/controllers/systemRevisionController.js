import * as service from '../services/systemRevisions.js';
export const adjustBill = async (req, res) => res.json(await service.adjustBill(req));
export const adjustmentHistory = async (req, res) => res.json(await service.adjustmentHistory(req));
export const renewLease = async (req, res) => res.json(await service.renewLease(req));
export const confirmZeroMonth = async (req, res) => res.json(await service.confirmZeroMonth(req));
export const collectionRange = async (req, res) => res.json(await service.collectionRange(req));
