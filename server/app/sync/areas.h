// areas.h - posts are grouped in map squares (zoom 12, about 8 km across in LA), so a phone
// only syncs the squares it is looking at. A set name looks like "a:701,1635".
#pragma once

#define AREA_NAME 32

void merc(double lat, double lng, double *mx, double *my);       // 0..1, like the map engine
void area_of(double lat, double lng, char out[AREA_NAME]);
// every square touched by the box mx0..mx1, my0..my1 (mercator). Returns how many (max `max`),
// or -1 if more than `max`.
int areas_in_box(double mx0, double my0, double mx1, double my1, char out[][AREA_NAME], int max);
int area_name_ok(const char *set);
