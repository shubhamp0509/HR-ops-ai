import { Module } from '@nestjs/common';
import { HybridRetriever } from './hybrid-retriever';

@Module({ providers: [HybridRetriever], exports: [HybridRetriever] })
export class RetrievalModule {}
