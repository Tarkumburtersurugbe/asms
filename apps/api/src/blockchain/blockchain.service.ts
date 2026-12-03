import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BlockchainTxStatus } from '@prisma/client';

@Injectable()
export class BlockchainService {
  constructor(private prisma: PrismaService) {}

  async getNetworks() {
    return this.prisma.blockchainNetwork.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async getContracts() {
    return this.prisma.smartContract.findMany({ where: { isActive: true }, include: { network: true }, orderBy: { createdAt: 'desc' } });
  }

  async getTransaction(id: string) {
    return this.prisma.blockchainTransaction.findUnique({ where: { id }, include: { network: true, contract: true, events: true, anchor: true } });
  }

  async verify(referenceType: string, referenceId: string) {
    const anchor = await this.prisma.blockchainAnchor.findFirst({
      where: { referenceType, referenceId },
      orderBy: { recordVersion: 'desc' },
      include: { transaction: true },
    });
    if (!anchor) return { result: 'ANCHOR_NOT_FOUND', referenceType, referenceId };
    if (!anchor.transaction) return { result: 'TX_PENDING', anchor };
    if (anchor.transaction.status === BlockchainTxStatus.PENDING || anchor.transaction.status === BlockchainTxStatus.SUBMITTED) {
      return { result: 'TX_PENDING', anchor };
    }
    if (anchor.transaction.status === BlockchainTxStatus.FAILED) {
      return { result: 'TX_FAILED', anchor };
    }
    if (anchor.transaction.status === BlockchainTxStatus.CONFIRMED) {
      return { result: 'VERIFIED', anchor, txHash: anchor.transaction.txHash };
    }
    return { result: 'VERIFICATION_UNAVAILABLE', anchor };
  }

  async getHealth() {
    const networks = await this.prisma.blockchainNetwork.count({ where: { isActive: true } });
    const pendingTx = await this.prisma.blockchainTransaction.count({ where: { status: { in: [BlockchainTxStatus.PENDING, BlockchainTxStatus.SUBMITTED, BlockchainTxStatus.CONFIRMING] } } });
    const failedTx = await this.prisma.blockchainTransaction.count({ where: { status: BlockchainTxStatus.FAILED } });
    return { activeNetworks: networks, pendingTransactions: pendingTx, failedTransactions: failedTx, status: failedTx > 0 ? 'DEGRADED' : pendingTx > 100 ? 'BACKLOG' : 'HEALTHY' };
  }
}
