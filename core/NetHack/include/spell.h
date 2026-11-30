/* $NHDT-Header: NetHack 5.0 spell.h 2026/06/20_22:26:43 NetHack-5.0:1.23 $ */
/* Copyright 1986, M. Stephenson                                  */
/* NetHack may be freely redistributed.  See license for details. */

#ifndef SPELL_H
#define SPELL_H

#define NO_SPELL 0
#define UNKNOWN_SPELL (-1)

/* spellbook re-use control; used when reading and when polymorphing */
#define MAX_SPELL_STUDY 3

struct spell {
    short sp_id;  /* spell id (== object.otyp) */
    xint16 sp_lev; /* power level */
    int sp_know;  /* knowledge of spell: turns left before it's forgotten */
    /* Polypiled: spell memory (savefile revision 1; see spell.c) */
    xint16 sp_stage;   /* memory stage, 0..SPM_MASTERED */
    xint16 sp_reviews; /* reviews made in this stage */
    int sp_cooldown;   /* turns until the next use counts as a review */
};

#define SPELL_REV0
#include "revision.h"
#undef SPELL_REV0

enum spellknowledge {
    spe_Forgotten  = -1, /* known but no longer castable */
    spe_Unknown    =  0, /* not yet known */
    spe_Fresh      =  1, /* castable if various casting criteria are met */
    spe_GoingStale =  2  /* still castable but nearly forgotten */
};

/* levels of memory destruction with a scroll of amnesia */
#define ALL_MAP 0x1
#define ALL_SPELLS 0x2

#define spellid(spell) svs.spl_book[spell].sp_id

/* how much Pw a spell of level lvl costs to cast? */
#define SPELL_LEV_PW(lvl) ((lvl) * 5)

#endif /* SPELL_H */
