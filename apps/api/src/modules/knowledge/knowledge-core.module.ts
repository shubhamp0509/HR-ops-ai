import { Module } from '@nestjs/common';
import { IngestionService } from './ingestion.service';
import { DocumentParser } from './parsing/document-parser';
import { TagSuggester } from './tagging/tag-suggester';

/** Parsing, tagging and indexing: used by the worker and by scripts. */
@Module({
  providers: [DocumentParser, TagSuggester, IngestionService],
  exports: [IngestionService],
})
export class KnowledgeCoreModule {}
